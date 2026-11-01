import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import {
  Prisma,
  boq_lines,
  estimate_change_requests,
  estimate_versions,
  estimates,
  payment_milestones,
} from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { BoqCalculatorService } from '../boq/boq-calculator.service';
import { BoqTotalsService } from '../boq/boq-totals.service';
import { MaterialsService } from '../materials/materials.service';
import { PaymentsService } from '../payments/payments.service';
import { AddEstimateItemDto } from './dto/add-estimate-item.dto';
import { ApproveEstimateDto } from './dto/approve-estimate.dto';
import { RequestChangesDto } from './dto/request-changes.dto';
import { ResolveChangeRequestDto } from './dto/resolve-change-request.dto';
import { SnapshotItem, diffEstimateSnapshots } from './estimate-version-diff';
import { GenerateEstimateFromPlannerDto } from './dto/generate-estimate-from-planner.dto';
import { RecalculateEstimateDto } from './dto/recalculate-estimate.dto';
import { UpdateEstimateItemDto } from './dto/update-estimate-item.dto';
import { ImportEstimateRateBookDto } from './dto/import-estimate-rate-book.dto';
import {
  ESTIMATOR_CALCULATION_VERSION,
  FloorPlanEstimatorService,
  GeneratedEstimateLine,
  EstimateRateCandidate,
} from './floor-plan-estimator.service';

@Injectable()
export class EstimatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly auditLogService: AuditLogService,
    private readonly materialsService: MaterialsService,
    private readonly boqCalculator: BoqCalculatorService,
    private readonly boqTotals: BoqTotalsService,
    private readonly paymentsService: PaymentsService,
    private readonly floorPlanEstimator: FloorPlanEstimatorService,
  ) {}

  async createDraft(
    projectId: string,
    scope: ProjectAccessScope,
    actorUserId?: string,
  ): Promise<estimates> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`estimate-project:${projectId}`}))::text`;
      const version = await this.nextVersion(projectId, tx);
      const created = await tx.estimates.create({
        data: {
          id: `estimate_${randomUUID()}`,
          project_id: projectId,
          version,
        },
      });

      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'estimate.create',
          resourceType: 'estimates',
          resourceId: created.id,
          afterJson: created,
        },
        tx,
      );

      return created;
    });
  }

  async createFromPlanner(
    projectId: string,
    scope: ProjectAccessScope,
    dto: GenerateEstimateFromPlannerDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    const session = await this.getPlannerSessionOrThrow(
      projectId,
      dto.plannerSessionId,
    );
    if (!dto.materialSelections?.length) {
      throw new BadRequestException(
        'Preview quantities and select the required catalogue materials before creating an estimate',
      );
    }
    const inputHash = hashInput(dto);
    const existing = await this.prisma.estimates.findFirst({
      where: { project_id: projectId, input_hash: inputHash },
    });
    if (existing) return this.withTotals(projectId, existing);

    const catalog = await this.materialsService.findAll(undefined, {
      organizationId: project.organization_id,
    });
    const importedRates = await this.loadApprovedRates(
      projectId,
      project.organization_id,
      dto.projectLocation,
    );
    const generated = this.floorPlanEstimator.estimate(
      dto,
      catalog,
      dto.projectLocation,
      importedRates,
    );
    const estimateId = `estimate_${randomUUID()}`;
    const generatedAt = new Date();
    const materialById = new Map(
      catalog.map((material) => [material.id, material]),
    );
    let created: estimates;

    try {
      created = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`estimate-project:${projectId}`}))::text`;
        const repeated = await tx.estimates.findFirst({
          where: { project_id: projectId, input_hash: inputHash },
        });
        if (repeated) return repeated;
        const version = await this.nextVersion(projectId, tx);
        const candidates = await tx.estimates.findMany({
          where: {
            project_id: projectId,
            source_type: 'PLANNER',
            status: {
              in: [
                'DRAFT',
                'GENERATED_DRAFT',
                'ADMIN_REVIEW',
                'PUBLISHED',
                'CHANGES_REQUESTED',
              ],
            },
          },
          select: { id: true },
          orderBy: { id: 'asc' },
        });
        for (const candidate of candidates)
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`estimate:${candidate.id}`}))::text`;

        await tx.estimates.updateMany({
          where: {
            project_id: projectId,
            source_type: 'PLANNER',
            status: {
              in: [
                'DRAFT',
                'GENERATED_DRAFT',
                'ADMIN_REVIEW',
                'PUBLISHED',
                'CHANGES_REQUESTED',
              ],
            },
          },
          data: { status: 'SUPERSEDED' },
        });

        const estimate = await tx.estimates.create({
          data: {
            id: estimateId,
            project_id: projectId,
            version,
            status: 'GENERATED_DRAFT',
            source_type: 'PLANNER',
            planner_session_id: dto.plannerSessionId,
            design_revision: dto.designRevision,
            estimate_level: 'PRELIMINARY',
            input_hash: inputHash,
            input_snapshot_json: {
              confirmed: dto,
              plannerPreferences: parseJson(session.preferences_json),
              plannerPlan: parseJson(session.result_json),
            } as unknown as Prisma.InputJsonValue,
            assumptions_json: generated.assumptions as Prisma.InputJsonValue,
            rate_book_version: generated.rateBookVersions.join(', '),
            calculation_version: ESTIMATOR_CALCULATION_VERSION,
            confidence_summary_json: generated.confidenceSummary,
            cost_low_inr: generated.costLowInr,
            cost_high_inr: generated.costHighInr,
            exclusions_json: generated.exclusions,
            generated_at: generatedAt,
          },
        });

        for (const [sortOrder, line] of generated.lines.entries()) {
          await tx.boq_lines.create({
            data: this.generatedLineData(
              projectId,
              estimateId,
              line,
              sortOrder,
              materialById.get(line.materialId ?? '')?.hsn_sac_code,
            ),
          });
        }
        await this.auditLogService.record(
          {
            actorUserId,
            organizationId: project.organization_id,
            projectId,
            action: 'estimate.generate_from_planner',
            resourceType: 'estimates',
            resourceId: estimate.id,
            afterJson: {
              plannerSessionId: dto.plannerSessionId,
              inputHash,
              lineCount: generated.lines.length,
              costLowInr: generated.costLowInr,
              costHighInr: generated.costHighInr,
            },
          },
          tx,
        );
        return estimate;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const raced = await this.prisma.estimates.findFirst({
          where: { project_id: projectId, input_hash: inputHash },
        });
        if (raced) return this.withTotals(projectId, raced);
      }
      throw error;
    }

    return this.withTotals(projectId, created);
  }

  async previewFromPlanner(
    projectId: string,
    scope: ProjectAccessScope,
    dto: GenerateEstimateFromPlannerDto,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    await this.getPlannerSessionOrThrow(projectId, dto.plannerSessionId);
    const catalog = await this.materialsService.findAll(undefined, {
      organizationId: project.organization_id,
    });
    return this.floorPlanEstimator.preview(dto, catalog);
  }

  async importRateBook(
    projectId: string,
    scope: ProjectAccessScope,
    dto: ImportEstimateRateBookDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    const effectiveDate = new Date(dto.effectiveDate);
    const effectiveTo = dto.effectiveTo ? new Date(dto.effectiveTo) : undefined;
    if (effectiveTo && effectiveTo <= effectiveDate) {
      throw new BadRequestException(
        'effectiveTo must be later than effectiveDate',
      );
    }
    const projectSpecific = dto.sourceCategory === 'SUPPLIER_QUOTE';
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.estimate_rate_books.create({
          data: {
            id: `estimate_rate_book_${randomUUID()}`,
            organization_id: project.organization_id,
            project_id: projectSpecific ? projectId : null,
            version: dto.version,
            source_category: dto.sourceCategory,
            location: dto.location,
            effective_date: effectiveDate,
            effective_to: effectiveTo ?? null,
            approved_by: actorUserId,
            approved_at: new Date(),
            items: {
              create: dto.items.map((item) => ({
                id: `estimate_rate_item_${randomUUID()}`,
                assembly_code: item.assemblyCode,
                label: item.label,
                unit: item.unit,
                source_item_code: item.sourceItemCode,
                base_rate_inr: Math.round(item.baseRateInr),
                adjustment_percent: item.adjustmentPercent ?? 0,
              })),
            },
          },
          include: { items: true },
        });

        await this.auditLogService.record(
          {
            actorUserId,
            organizationId: project.organization_id,
            projectId,
            action: 'estimate.rate_book.import',
            resourceType: 'estimate_rate_books',
            resourceId: created.id,
            afterJson: {
              version: created.version,
              sourceCategory: created.source_category,
              location: created.location,
              itemCount: created.items.length,
            },
          },
          tx,
        );
        return created;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          `Rate book version ${dto.version} already exists for this organization`,
        );
      }
      throw error;
    }
  }

  async listForProject(projectId: string, scope: ProjectAccessScope) {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    return this.prisma.estimates.findMany({
      where: { project_id: projectId },
      orderBy: { version: 'desc' },
      // Let the portal identify empty drafts without fetching every estimate's
      // full item list. The detail endpoint remains the source for item data.
      include: { _count: { select: { boq_lines: true } } },
    });
  }

  async findOne(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
  ) {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    const estimate = await this.getOwnedOrThrow(projectId, estimateId);
    return this.withTotals(projectId, estimate);
  }

  async addItem(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
    dto: AddEstimateItemDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    return this.estimateTransaction(estimateId, async (tx) => {
      const estimate = await this.getOwnedOrThrow(projectId, estimateId, tx);
      this.assertEditable(estimate);

      const isCustom = !dto.materialId;
      if (
        isCustom &&
        (!dto.customLabel ||
          !dto.customCategory ||
          !dto.customUnit ||
          dto.customRateInr === undefined)
      ) {
        throw new BadRequestException(
          'Provide either materialId, or customLabel/customCategory/customUnit/customRateInr together',
        );
      }
      if (
        !isCustom &&
        (dto.customLabel ||
          dto.customCategory ||
          dto.customUnit ||
          dto.customRateInr !== undefined)
      ) {
        throw new BadRequestException(
          'Provide either materialId or the custom* fields, not both',
        );
      }

      const sortOrder = await this.nextSortOrder(estimateId, tx);
      const wastagePercent = dto.wastagePercent ?? 0;
      const marginPercent = dto.marginPercent ?? 0;
      const discountPercent = dto.discountPercent ?? 0;

      let created: boq_lines;
      if (isCustom) {
        const { taxableAmountInr, calculationVersion, rateSnapshot } =
          this.boqCalculator.computeLine({
            quantity: dto.quantity,
            unitRateInr: dto.customRateInr!,
            wastagePercent,
            marginPercent,
            discountPercent,
          });
        created = await tx.boq_lines.create({
          data: {
            id: `boq_line_${randomUUID()}`,
            project_id: projectId,
            estimate_id: estimateId,
            status: 'DRAFT',
            label: dto.customLabel!,
            category: dto.customCategory!,
            quantity: dto.quantity,
            unit_rate_inr: dto.customRateInr!,
            unit: dto.customUnit!,
            sort_order: sortOrder,
            wastage_percent: wastagePercent,
            margin_percent: marginPercent,
            discount_percent: discountPercent,
            taxable_amount_inr: taxableAmountInr,
            calculation_version: calculationVersion,
            rate_snapshot_json: rateSnapshot as Prisma.InputJsonValue,
            hsn_sac_code: dto.customHsnSacCode,
          },
        });
      } else {
        // Same tenant-visibility rule and server-derivation as
        // BoqService.addLine — a client-supplied rate/label/category/unit is
        // never accepted for a catalog pick, only for the custom-item branch
        // above (see AddEstimateItemDto).
        const material = await this.materialsService.findOne(
          dto.materialId!,
          {
            organizationId: project.organization_id,
          },
          tx,
        );
        const { taxableAmountInr, calculationVersion, rateSnapshot } =
          this.boqCalculator.computeLine({
            quantity: dto.quantity,
            unitRateInr: material.rate_inr,
            wastagePercent,
            marginPercent,
            discountPercent,
          });
        created = await tx.boq_lines.create({
          data: {
            id: `boq_line_${randomUUID()}`,
            project_id: projectId,
            estimate_id: estimateId,
            status: 'DRAFT',
            material_id: material.id,
            label: material.name,
            category: material.category,
            quantity: dto.quantity,
            unit_rate_inr: material.rate_inr,
            unit: material.unit,
            sort_order: sortOrder,
            wastage_percent: wastagePercent,
            margin_percent: marginPercent,
            discount_percent: discountPercent,
            taxable_amount_inr: taxableAmountInr,
            calculation_version: calculationVersion,
            rate_snapshot_json: rateSnapshot as Prisma.InputJsonValue,
            hsn_sac_code: material.hsn_sac_code,
          },
        });
      }

      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: isCustom ? 'estimate.add_custom_item' : 'estimate.add_item',
          resourceType: 'boq_lines',
          resourceId: created.id,
          afterJson: created,
        },
        tx,
      );

      return this.withTotals(projectId, estimate, tx);
    });
  }

  async removeItem(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
    lineId: string,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    return this.estimateTransaction(estimateId, async (tx) => {
      const estimate = await this.getOwnedOrThrow(projectId, estimateId, tx);
      this.assertEditable(estimate);

      const existing = await tx.boq_lines.findFirst({
        where: { id: lineId, estimate_id: estimateId },
      });
      if (!existing) {
        throw new NotFoundException(
          `Item ${lineId} not found in estimate ${estimateId}`,
        );
      }

      await tx.boq_lines.delete({ where: { id: lineId } });

      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'estimate.remove_item',
          resourceType: 'boq_lines',
          resourceId: lineId,
          beforeJson: existing,
        },
        tx,
      );

      return this.withTotals(projectId, estimate, tx);
    });
  }

  async updateItem(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
    lineId: string,
    dto: UpdateEstimateItemDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    return this.estimateTransaction(estimateId, async (tx) => {
      const estimate = await this.getOwnedOrThrow(projectId, estimateId, tx);
      this.assertEditable(estimate);
      const existing = await tx.boq_lines.findFirst({
        where: { id: lineId, estimate_id: estimateId },
      });
      if (!existing) {
        throw new NotFoundException(
          `Item ${lineId} not found in estimate ${estimateId}`,
        );
      }

      const quantity = dto.quantity ?? existing.quantity;
      const unitRateInr = dto.unitRateInr ?? existing.unit_rate_inr;
      const wastagePercent = dto.wastagePercent ?? existing.wastage_percent;
      const marginPercent = dto.marginPercent ?? existing.margin_percent;
      const discountPercent = dto.discountPercent ?? existing.discount_percent;
      const calculated = this.boqCalculator.computeLine({
        quantity,
        unitRateInr,
        wastagePercent,
        marginPercent,
        discountPercent,
      });
      const updated = await tx.boq_lines.update({
        where: { id: lineId },
        data: {
          quantity,
          raw_quantity: quantity,
          effective_quantity: calculated.effectiveQuantity,
          unit_rate_inr: unitRateInr,
          wastage_percent: wastagePercent,
          margin_percent: marginPercent,
          discount_percent: discountPercent,
          taxable_amount_inr: calculated.taxableAmountInr,
          calculation_version: calculated.calculationVersion,
          rate_snapshot_json: {
            ...calculated.rateSnapshot,
            source: 'ADMIN_OVERRIDE',
            effectiveAt: new Date().toISOString(),
            previous: existing.rate_snapshot_json,
          },
          line_source: 'OVERRIDDEN',
          override_reason: dto.overrideReason,
          calculation_inputs_json: {
            previous: existing.calculation_inputs_json,
            overrideReason: dto.overrideReason,
            overriddenBy: actorUserId,
          },
        },
      });
      await tx.estimates.update({
        where: { id: estimateId },
        data: { status: 'ADMIN_REVIEW', estimate_level: 'PRELIMINARY' },
      });

      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'estimate.item.override',
          resourceType: 'boq_lines',
          resourceId: lineId,
          beforeJson: existing,
          afterJson: updated,
        },
        tx,
      );
      return this.withTotals(
        projectId,
        {
          ...estimate,
          status: 'ADMIN_REVIEW',
        },
        tx,
      );
    });
  }

  async recalculate(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
    dto: RecalculateEstimateDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    return this.estimateTransaction(estimateId, async (tx) => {
      const estimate = await this.getOwnedOrThrow(projectId, estimateId, tx);
      this.assertEditable(estimate);
      if (estimate.source_type !== 'PLANNER') {
        throw new ConflictException(
          'Only planner-generated estimates can be recalculated',
        );
      }

      const snapshot = asRecord(estimate.input_snapshot_json);
      const confirmed = asRecord(snapshot?.confirmed);
      const savedPlannerSessionId =
        typeof confirmed?.plannerSessionId === 'string'
          ? confirmed.plannerSessionId
          : undefined;
      const plannerSessionId =
        dto.plannerSessionId ??
        estimate.planner_session_id ??
        savedPlannerSessionId;
      if (!plannerSessionId) {
        throw new BadRequestException(
          'Planner session is required to recalculate',
        );
      }
      const merged = {
        ...confirmed,
        ...dto,
        plannerSessionId,
      } as unknown as GenerateEstimateFromPlannerDto;
      await this.getPlannerSessionOrThrow(
        projectId,
        merged.plannerSessionId,
        tx,
      );

      const catalog = await this.materialsService.findAll(
        undefined,
        {
          organizationId: project.organization_id,
        },
        tx,
      );
      const importedRates = await this.loadApprovedRates(
        projectId,
        project.organization_id,
        merged.projectLocation,
        tx,
      );
      const generated = this.floorPlanEstimator.estimate(
        merged,
        catalog,
        merged.projectLocation,
        importedRates,
      );
      const overridden = await tx.boq_lines.findMany({
        where: { estimate_id: estimateId, line_source: 'OVERRIDDEN' },
        select: { assembly_code: true },
      });
      const overriddenCodes = new Set(
        overridden.map((line) => line.assembly_code).filter(Boolean),
      );
      const lines = generated.lines.filter(
        (line) => !overriddenCodes.has(line.assemblyCode),
      );
      const materialById = new Map(
        catalog.map((material) => [material.id, material]),
      );
      const generatedAt = new Date();
      const inputHash = hashInput(merged);

      {
        await tx.boq_lines.deleteMany({
          where: { estimate_id: estimateId, line_source: 'GENERATED' },
        });
        const lastRetained = await tx.boq_lines.findFirst({
          where: { estimate_id: estimateId },
          orderBy: { sort_order: 'desc' },
          select: { sort_order: true },
        });
        let sortOrder = (lastRetained?.sort_order ?? -1) + 1;
        for (const line of lines) {
          await tx.boq_lines.create({
            data: this.generatedLineData(
              projectId,
              estimateId,
              line,
              sortOrder++,
              materialById.get(line.materialId ?? '')?.hsn_sac_code,
            ),
          });
        }
        await tx.estimates.update({
          where: { id: estimateId },
          data: {
            status: 'ADMIN_REVIEW',
            estimate_level: 'PRELIMINARY',
            input_hash: inputHash,
            input_snapshot_json: {
              ...snapshot,
              confirmed: merged,
            } as unknown as Prisma.InputJsonValue,
            assumptions_json: generated.assumptions as Prisma.InputJsonValue,
            confidence_summary_json: generated.confidenceSummary,
            cost_low_inr: generated.costLowInr,
            cost_high_inr: generated.costHighInr,
            exclusions_json: generated.exclusions,
            rate_book_version: generated.rateBookVersions.join(', '),
            generated_at: generatedAt,
            published_by: null,
            published_at: null,
          },
        });
      }

      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'estimate.recalculate',
          resourceType: 'estimates',
          resourceId: estimateId,
          afterJson: {
            generatedLineCount: lines.length,
            retainedOverrideCount: overriddenCodes.size,
            inputHash,
          },
        },
        tx,
      );
      return this.withTotals(
        projectId,
        await this.getOwnedOrThrow(projectId, estimateId, tx),
        tx,
      );
    });
  }

  async publish(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    return this.estimateTransaction(estimateId, async (tx) => {
      const estimate = await this.getOwnedOrThrow(projectId, estimateId, tx);
      this.assertEditable(estimate);
      const items = await this.itemsFor(estimateId, tx);
      if (!items.length) {
        throw new BadRequestException(
          'Add at least one item before publishing',
        );
      }
      const openRequest = await tx.estimate_change_requests.findFirst({
        where: { estimate_id: estimateId, status: 'OPEN' },
      });
      if (openRequest) {
        throw new ConflictException(
          `Resolve change request ${openRequest.id} before publishing`,
        );
      }

      const version = await this.createVersion(
        projectId,
        scope,
        estimateId,
        actorUserId,
        tx,
      );
      const publishedAt = new Date();
      const claimed = await tx.estimates.updateMany({
        where: { id: estimateId, status: estimate.status },
        data: {
          status: 'PUBLISHED',
          estimate_level: 'VERIFIED',
          published_by: actorUserId,
          published_at: publishedAt,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException(
          `Estimate ${estimateId} changed while it was being published`,
        );
      }
      const published = {
        ...estimate,
        status: 'PUBLISHED',
        estimate_level: 'VERIFIED',
        published_by: actorUserId ?? null,
        published_at: publishedAt,
      };
      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'estimate.publish',
          resourceType: 'estimates',
          resourceId: estimateId,
          afterJson: {
            publishedBy: actorUserId,
            publishedAt,
            snapshotVersion: version.snapshot_version,
            provisionalLineCount: items.filter((item) => item.is_provisional)
              .length,
          },
        },
        tx,
      );
      return this.withTotals(projectId, published, tx);
    });
  }

  // Snapshots the estimate's current items + totals as a new immutable
  // estimate_versions row. Not restricted to DRAFT estimates — snapshotting
  // never mutates the estimate itself, and Phase 6's approval will call
  // this same method automatically once it exists.
  async createVersion(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
    actorUserId?: string,
    client?: Prisma.TransactionClient,
  ): Promise<estimate_versions> {
    // An internal caller already resolved scope before passing its transaction.
    const project = client
      ? await client.projects.findUniqueOrThrow({ where: { id: projectId } })
      : await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    return this.estimateTransaction(
      estimateId,
      async (tx) => {
        const estimate = await this.getOwnedOrThrow(projectId, estimateId, tx);

        const items = await this.itemsFor(estimateId, tx);
        const totals = await this.boqTotals.computeTotals(projectId, items, tx);
        const snapshotVersion = await this.nextSnapshotVersion(estimateId, tx);

        const created = await tx.estimate_versions.create({
          data: {
            id: `estimate_version_${randomUUID()}`,
            project_id: projectId,
            estimate_id: estimateId,
            snapshot_version: snapshotVersion,
            subtotal_inr: totals.subtotal,
            cgst_inr: totals.cgst,
            sgst_inr: totals.sgst,
            igst_inr: totals.igst,
            gst_inr: totals.gst,
            grand_total_inr: totals.grandTotal,
            items_snapshot_json: items,
            ...(estimate.input_snapshot_json
              ? {
                  input_snapshot_json: estimate.input_snapshot_json,
                }
              : {}),
            ...(estimate.assumptions_json
              ? {
                  assumptions_json: estimate.assumptions_json,
                }
              : {}),
            rate_book_version: estimate.rate_book_version,
            calculation_version: estimate.calculation_version,
            created_by: actorUserId,
          },
        });

        await this.auditLogService.record(
          {
            actorUserId,
            organizationId: project.organization_id,
            projectId,
            action: 'estimate.version.create',
            resourceType: 'estimate_versions',
            resourceId: created.id,
            afterJson: created,
          },
          tx,
        );

        return created;
      },
      client,
    );
  }

  async listVersions(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
  ): Promise<estimate_versions[]> {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    await this.getOwnedOrThrow(projectId, estimateId);
    return this.prisma.estimate_versions.findMany({
      where: { estimate_id: estimateId },
      orderBy: { snapshot_version: 'desc' },
    });
  }

  async compareVersions(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
    snapshotVersionA: number,
    snapshotVersionB: number,
  ) {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    await this.getOwnedOrThrow(projectId, estimateId);

    const [versionA, versionB] = await Promise.all([
      this.getOwnedVersionOrThrow(estimateId, snapshotVersionA),
      this.getOwnedVersionOrThrow(estimateId, snapshotVersionB),
    ]);

    const diff = diffEstimateSnapshots(
      versionA.items_snapshot_json as unknown as SnapshotItem[],
      versionB.items_snapshot_json as unknown as SnapshotItem[],
    );

    return { versionA, versionB, ...diff };
  }

  // Freezes the estimate (spec 4.3 row 6: "Approval creates an audit log
  // and freezes estimate items"). Every child boq_lines row flips to
  // APPROVED too — that's what makes an approved estimate's items appear
  // in the main BOQ view (BoqService.buildBoqResponse filters to
  // status: 'APPROVED'). Blocked while an OPEN change request exists —
  // the client's "not yet" branch must be resolved first.
  async approve(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
    dto: ApproveEstimateDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    return this.estimateTransaction(estimateId, async (tx) => {
      const estimate = await this.getOwnedOrThrow(projectId, estimateId, tx);
      this.assertPublished(estimate);

      const openChangeRequest = await tx.estimate_change_requests.findFirst({
        where: { estimate_id: estimateId, status: 'OPEN' },
      });
      if (openChangeRequest) {
        throw new ConflictException(
          `Estimate ${estimateId} has an open change request and cannot be approved until it is resolved`,
        );
      }

      const approvedAt = new Date();
      {
        const claimed = await tx.estimates.updateMany({
          where: { id: estimateId, status: 'PUBLISHED' },
          data: {
            status: 'USER_APPROVED',
            approved_by: actorUserId,
            approved_at: approvedAt,
          },
        });
        if (claimed.count !== 1) {
          throw new ConflictException(
            `Estimate ${estimateId} was already approved or changed`,
          );
        }
        await tx.boq_lines.updateMany({
          where: { estimate_id: estimateId },
          data: { status: 'APPROVED' },
        });
      }

      // Reuses the same snapshot logic and audit trail as an explicit
      // "save version" action (Phase 5) — approval is just the moment Phase
      // 6 always wants one taken.
      const version = await this.createVersion(
        projectId,
        scope,
        estimateId,
        actorUserId,
        tx,
      );

      let paymentMilestone: payment_milestones | null = null;
      if (dto.createPaymentMilestones) {
        paymentMilestone = await this.paymentsService.createMilestone(
          projectId,
          scope,
          {
            label: `Estimate v${estimate.version} approval`,
            dateLabel: `Approved ${approvedAt.toISOString().slice(0, 10)}`,
            amountInr: version.grand_total_inr,
          },
          actorUserId,
          tx,
        );
      }

      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'estimate.approve',
          resourceType: 'estimates',
          resourceId: estimateId,
          afterJson: {
            approvedBy: actorUserId,
            approvedAt,
            grandTotalInr: version.grand_total_inr,
          },
        },
        tx,
      );

      const approvedEstimate = await this.getOwnedOrThrow(
        projectId,
        estimateId,
        tx,
      );
      const result = await this.withTotals(projectId, approvedEstimate, tx);
      return { ...result, version, paymentMilestone };
    });
  }

  // The client's (or PM's) "not yet" branch — an alternative to approve()
  // from the same decision point, raised like a support ticket rather than
  // a hard rejection: the estimate stays DRAFT and editable, the PM
  // addresses the feedback via the existing add/removeItem endpoints, then
  // resolves this request. Only one OPEN request is allowed per estimate
  // at a time, to keep this a single request/response pair, not a thread.
  async requestChanges(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
    dto: RequestChangesDto,
    actorUserId?: string,
  ): Promise<estimate_change_requests> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    return this.estimateTransaction(estimateId, async (tx) => {
      const estimate = await this.getOwnedOrThrow(projectId, estimateId, tx);
      this.assertPublished(estimate);

      const existingOpen = await tx.estimate_change_requests.findFirst({
        where: { estimate_id: estimateId, status: 'OPEN' },
      });
      if (existingOpen) {
        throw new ConflictException(
          `Estimate ${estimateId} already has an open change request`,
        );
      }

      const created = await tx.estimate_change_requests.create({
        data: {
          id: `estimate_change_request_${randomUUID()}`,
          estimate_id: estimateId,
          project_id: projectId,
          raised_by: actorUserId,
          reason: dto.reason,
        },
      });
      await tx.estimates.update({
        where: { id: estimateId },
        data: { status: 'CHANGES_REQUESTED', estimate_level: 'PRELIMINARY' },
      });

      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'estimate.change_request.create',
          resourceType: 'estimate_change_requests',
          resourceId: created.id,
          afterJson: created,
        },
        tx,
      );

      return created;
    });
  }

  async listChangeRequests(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
  ): Promise<estimate_change_requests[]> {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    await this.getOwnedOrThrow(projectId, estimateId);
    return this.prisma.estimate_change_requests.findMany({
      where: { estimate_id: estimateId },
      orderBy: { created_at: 'desc' },
    });
  }

  async resolveChangeRequest(
    projectId: string,
    scope: ProjectAccessScope,
    estimateId: string,
    changeRequestId: string,
    dto: ResolveChangeRequestDto,
    actorUserId?: string,
  ): Promise<estimate_change_requests> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    return this.estimateTransaction(estimateId, async (tx) => {
      await this.getOwnedOrThrow(projectId, estimateId, tx);

      const changeRequest = await tx.estimate_change_requests.findFirst({
        where: { id: changeRequestId, estimate_id: estimateId },
      });
      if (!changeRequest) {
        throw new NotFoundException(
          `Change request ${changeRequestId} not found for estimate ${estimateId}`,
        );
      }
      if (changeRequest.status !== 'OPEN') {
        throw new ConflictException(
          `Change request ${changeRequestId} is already ${changeRequest.status}`,
        );
      }

      const updated = await tx.estimate_change_requests.update({
        where: { id: changeRequestId },
        data: {
          status: 'RESOLVED',
          resolved_by: actorUserId,
          resolved_at: new Date(),
          resolution_note: dto.resolutionNote,
        },
      });
      await tx.estimates.update({
        where: { id: estimateId },
        data: { status: 'ADMIN_REVIEW', estimate_level: 'PRELIMINARY' },
      });

      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'estimate.change_request.resolve',
          resourceType: 'estimate_change_requests',
          resourceId: changeRequestId,
          beforeJson: changeRequest,
          afterJson: updated,
        },
        tx,
      );

      return updated;
    });
  }

  private async estimateTransaction<T>(
    estimateId: string,
    run: (tx: Prisma.TransactionClient) => Promise<T>,
    client?: Prisma.TransactionClient,
  ): Promise<T> {
    const execute = async (tx: Prisma.TransactionClient) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`estimate:${estimateId}`}))::text`;
      return run(tx);
    };
    return client
      ? execute(client)
      : this.prisma.$transaction(execute, { timeout: 30000 });
  }

  private async getOwnedVersionOrThrow(
    estimateId: string,
    snapshotVersion: number,
  ): Promise<estimate_versions> {
    const version = await this.prisma.estimate_versions.findFirst({
      where: { estimate_id: estimateId, snapshot_version: snapshotVersion },
    });
    if (!version) {
      throw new NotFoundException(
        `Version ${snapshotVersion} not found for estimate ${estimateId}`,
      );
    }
    return version;
  }

  private async nextSnapshotVersion(
    estimateId: string,
    client: Pick<PrismaService, 'estimate_versions'> = this.prisma,
  ): Promise<number> {
    const last = await client.estimate_versions.findFirst({
      where: { estimate_id: estimateId },
      orderBy: { snapshot_version: 'desc' },
      select: { snapshot_version: true },
    });
    return (last?.snapshot_version ?? 0) + 1;
  }

  private itemsFor(
    estimateId: string,
    client: Pick<PrismaService, 'boq_lines'> = this.prisma,
  ) {
    return client.boq_lines.findMany({
      where: { estimate_id: estimateId },
      orderBy: { sort_order: 'asc' },
    });
  }

  // Rolls up itemized cost + GST (Phases 3/4) for a draft estimate exactly
  // like BoqService.buildBoqResponse does for the approved BOQ — a draft is
  // just as much a set of boq_lines, and a PM/client should see real totals
  // before approving, not just a bare item list.
  private async withTotals(
    projectId: string,
    estimate: estimates,
    client: Pick<
      PrismaService,
      'boq_lines' | 'projects' | 'organizations' | 'gst_rates'
    > = this.prisma,
  ) {
    const items = await this.itemsFor(estimate.id, client);
    const totals = await this.boqTotals.computeTotals(projectId, items, client);
    return { ...estimate, items, ...totals };
  }

  private assertEditable(estimate: estimates): void {
    if (
      ![
        'DRAFT',
        'GENERATED_DRAFT',
        'ADMIN_REVIEW',
        'CHANGES_REQUESTED',
      ].includes(estimate.status)
    ) {
      throw new ConflictException(
        `Estimate ${estimate.id} is ${estimate.status} and can no longer be edited`,
      );
    }
  }

  private assertPublished(estimate: estimates): void {
    if (estimate.status !== 'PUBLISHED') {
      throw new ConflictException(
        `Estimate ${estimate.id} must be published by an admin before homeowner approval or change requests`,
      );
    }
  }

  private async getPlannerSessionOrThrow(
    projectId: string,
    sessionId: string,
    client: Pick<PrismaService, 'planner_sessions'> = this.prisma,
  ) {
    const session = await client.planner_sessions.findFirst({
      where: { id: sessionId, project_id: projectId },
    });
    if (
      !session ||
      session.preferences_json === '{}' ||
      !session.result_json ||
      session.result_json === '{}'
    ) {
      throw new NotFoundException(
        `Planner session ${sessionId} with a completed plan was not found in project ${projectId}`,
      );
    }
    return session;
  }

  private generatedLineData(
    projectId: string,
    estimateId: string,
    line: GeneratedEstimateLine,
    sortOrder: number,
    hsnSacCode?: string | null,
  ): Prisma.boq_linesCreateInput {
    return {
      id: `boq_line_${randomUUID()}`,
      projects: { connect: { id: projectId } },
      estimates: { connect: { id: estimateId } },
      ...(line.materialId
        ? { materials: { connect: { id: line.materialId } } }
        : {}),
      status: 'DRAFT',
      label: line.label,
      category: line.category,
      quantity: line.quantity,
      raw_quantity: line.rawQuantity,
      effective_quantity: line.effectiveQuantity,
      unit_rate_inr: line.unitRateInr,
      unit: line.unit,
      sort_order: sortOrder,
      wastage_percent: line.wastagePercent,
      margin_percent: 0,
      discount_percent: 0,
      taxable_amount_inr: line.taxableAmountInr,
      calculation_version: line.calculationVersion,
      rate_snapshot_json: line.rateSnapshot as Prisma.InputJsonValue,
      hsn_sac_code: hsnSacCode,
      assembly_code: line.assemblyCode,
      source_category: line.sourceCategory,
      confidence_class: line.confidenceClass,
      line_source: 'GENERATED',
      formula_version: line.formulaVersion,
      calculation_inputs_json: line.calculationInputs as Prisma.InputJsonValue,
      is_provisional: line.isProvisional,
    };
  }

  private async loadApprovedRates(
    projectId: string,
    organizationId: string,
    location: string,
    client: Pick<PrismaService, 'estimate_rate_books'> = this.prisma,
  ): Promise<EstimateRateCandidate[]> {
    const now = new Date();
    const books = await client.estimate_rate_books.findMany({
      where: {
        organization_id: organizationId,
        approved_at: { lte: now },
        effective_date: { lte: now },
        AND: [
          { OR: [{ effective_to: null }, { effective_to: { gte: now } }] },
          { OR: [{ project_id: null }, { project_id: projectId }] },
        ],
      },
      include: { items: true },
      orderBy: { effective_date: 'desc' },
    });
    const requestedLocation = normalizeLocation(location);
    return books
      .filter((book) => {
        const bookLocation = normalizeLocation(book.location);
        return (
          bookLocation === requestedLocation ||
          bookLocation === 'all' ||
          bookLocation === 'india'
        );
      })
      .flatMap((book) => {
        if (!isRateSource(book.source_category)) return [];
        const sourceCategory = book.source_category;
        return book.items.map((item) => ({
          assemblyCode: item.assembly_code,
          label: item.label,
          unit: item.unit,
          sourceCategory,
          sourceItemCode: item.source_item_code,
          location: book.location,
          effectiveDate: book.effective_date,
          baseRateInr: item.base_rate_inr,
          adjustmentPercent: item.adjustment_percent,
          rateBookVersion: book.version,
        }));
      });
  }

  private async getOwnedOrThrow(
    projectId: string,
    estimateId: string,
    client: Pick<PrismaService, 'estimates'> = this.prisma,
  ): Promise<estimates> {
    const estimate = await client.estimates.findFirst({
      where: { id: estimateId, project_id: projectId },
    });
    if (!estimate) {
      throw new NotFoundException(
        `Estimate ${estimateId} not found in project ${projectId}`,
      );
    }
    return estimate;
  }

  private async nextVersion(
    projectId: string,
    client: Pick<PrismaService, 'estimates'> = this.prisma,
  ): Promise<number> {
    const last = await client.estimates.findFirst({
      where: { project_id: projectId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    return (last?.version ?? 0) + 1;
  }

  private async nextSortOrder(
    estimateId: string,
    client: Pick<PrismaService, 'boq_lines'> = this.prisma,
  ): Promise<number> {
    const last = await client.boq_lines.findFirst({
      where: { estimate_id: estimateId },
      orderBy: { sort_order: 'desc' },
      select: { sort_order: true },
    });
    return (last?.sort_order ?? -1) + 1;
  }
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, any> | null {
  return value !== null && typeof value === 'object'
    ? (value as Record<string, any>)
    : null;
}

function hashInput(value: unknown): string {
  return createHash('sha256').update(stableJson(value)).digest('hex');
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function normalizeLocation(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function isRateSource(
  value: string,
): value is EstimateRateCandidate['sourceCategory'] {
  return [
    'SUPPLIER_QUOTE',
    'STATE_PWD_SOR',
    'CPWD_DSR_DAR',
    'CPWD_PAR',
  ].includes(value);
}
