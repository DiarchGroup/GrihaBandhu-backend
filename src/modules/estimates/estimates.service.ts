import { randomUUID } from 'node:crypto';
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

    const version = await this.nextVersion(projectId);
    const created = await this.prisma.estimates.create({
      data: {
        id: `estimate_${randomUUID()}`,
        project_id: projectId,
        version,
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'estimate.create',
      resourceType: 'estimates',
      resourceId: created.id,
      afterJson: created,
    });

    return created;
  }

  async listForProject(projectId: string, scope: ProjectAccessScope) {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    return this.prisma.estimates.findMany({
      where: { project_id: projectId },
      orderBy: { version: 'desc' },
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
    const estimate = await this.getOwnedOrThrow(projectId, estimateId);
    this.assertDraft(estimate);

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

    const sortOrder = await this.nextSortOrder(estimateId);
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
      created = await this.prisma.boq_lines.create({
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
      const material = await this.materialsService.findOne(dto.materialId!, {
        organizationId: project.organization_id,
      });
      const { taxableAmountInr, calculationVersion, rateSnapshot } =
        this.boqCalculator.computeLine({
          quantity: dto.quantity,
          unitRateInr: material.rate_inr,
          wastagePercent,
          marginPercent,
          discountPercent,
        });
      created = await this.prisma.boq_lines.create({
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

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: isCustom ? 'estimate.add_custom_item' : 'estimate.add_item',
      resourceType: 'boq_lines',
      resourceId: created.id,
      afterJson: created,
    });

    return this.withTotals(projectId, estimate);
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
    const estimate = await this.getOwnedOrThrow(projectId, estimateId);
    this.assertDraft(estimate);

    const existing = await this.prisma.boq_lines.findFirst({
      where: { id: lineId, estimate_id: estimateId },
    });
    if (!existing) {
      throw new NotFoundException(
        `Item ${lineId} not found in estimate ${estimateId}`,
      );
    }

    await this.prisma.boq_lines.delete({ where: { id: lineId } });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'estimate.remove_item',
      resourceType: 'boq_lines',
      resourceId: lineId,
      beforeJson: existing,
    });

    return this.withTotals(projectId, estimate);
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
  ): Promise<estimate_versions> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    await this.getOwnedOrThrow(projectId, estimateId);

    const items = await this.itemsFor(estimateId);
    const totals = await this.boqTotals.computeTotals(projectId, items);
    const snapshotVersion = await this.nextSnapshotVersion(estimateId);

    const created = await this.prisma.estimate_versions.create({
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
        created_by: actorUserId,
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'estimate.version.create',
      resourceType: 'estimate_versions',
      resourceId: created.id,
      afterJson: created,
    });

    return created;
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
    const estimate = await this.getOwnedOrThrow(projectId, estimateId);
    this.assertDraft(estimate);

    const openChangeRequest =
      await this.prisma.estimate_change_requests.findFirst({
        where: { estimate_id: estimateId, status: 'OPEN' },
      });
    if (openChangeRequest) {
      throw new ConflictException(
        `Estimate ${estimateId} has an open change request and cannot be approved until it is resolved`,
      );
    }

    const approvedAt = new Date();
    await this.prisma.$transaction([
      this.prisma.estimates.update({
        where: { id: estimateId },
        data: {
          status: 'APPROVED',
          approved_by: actorUserId,
          approved_at: approvedAt,
        },
      }),
      this.prisma.boq_lines.updateMany({
        where: { estimate_id: estimateId },
        data: { status: 'APPROVED' },
      }),
    ]);

    // Reuses the same snapshot logic and audit trail as an explicit
    // "save version" action (Phase 5) — approval is just the moment Phase
    // 6 always wants one taken.
    const version = await this.createVersion(
      projectId,
      scope,
      estimateId,
      actorUserId,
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
      );
    }

    await this.auditLogService.record({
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
    });

    const approvedEstimate = await this.getOwnedOrThrow(projectId, estimateId);
    const result = await this.withTotals(projectId, approvedEstimate);
    return { ...result, version, paymentMilestone };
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
    const estimate = await this.getOwnedOrThrow(projectId, estimateId);
    this.assertDraft(estimate);

    const existingOpen = await this.prisma.estimate_change_requests.findFirst({
      where: { estimate_id: estimateId, status: 'OPEN' },
    });
    if (existingOpen) {
      throw new ConflictException(
        `Estimate ${estimateId} already has an open change request`,
      );
    }

    const created = await this.prisma.estimate_change_requests.create({
      data: {
        id: `estimate_change_request_${randomUUID()}`,
        estimate_id: estimateId,
        project_id: projectId,
        raised_by: actorUserId,
        reason: dto.reason,
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'estimate.change_request.create',
      resourceType: 'estimate_change_requests',
      resourceId: created.id,
      afterJson: created,
    });

    return created;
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
    await this.getOwnedOrThrow(projectId, estimateId);

    const changeRequest = await this.prisma.estimate_change_requests.findFirst({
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

    const updated = await this.prisma.estimate_change_requests.update({
      where: { id: changeRequestId },
      data: {
        status: 'RESOLVED',
        resolved_by: actorUserId,
        resolved_at: new Date(),
        resolution_note: dto.resolutionNote,
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'estimate.change_request.resolve',
      resourceType: 'estimate_change_requests',
      resourceId: changeRequestId,
      beforeJson: changeRequest,
      afterJson: updated,
    });

    return updated;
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

  private async nextSnapshotVersion(estimateId: string): Promise<number> {
    const last = await this.prisma.estimate_versions.findFirst({
      where: { estimate_id: estimateId },
      orderBy: { snapshot_version: 'desc' },
      select: { snapshot_version: true },
    });
    return (last?.snapshot_version ?? 0) + 1;
  }

  private itemsFor(estimateId: string) {
    return this.prisma.boq_lines.findMany({
      where: { estimate_id: estimateId },
      orderBy: { sort_order: 'asc' },
    });
  }

  // Rolls up itemized cost + GST (Phases 3/4) for a draft estimate exactly
  // like BoqService.buildBoqResponse does for the approved BOQ — a draft is
  // just as much a set of boq_lines, and a PM/client should see real totals
  // before approving, not just a bare item list.
  private async withTotals(projectId: string, estimate: estimates) {
    const items = await this.itemsFor(estimate.id);
    const totals = await this.boqTotals.computeTotals(projectId, items);
    return { ...estimate, items, ...totals };
  }

  private assertDraft(estimate: estimates): void {
    if (estimate.status !== 'DRAFT') {
      throw new ConflictException(
        `Estimate ${estimate.id} is ${estimate.status} and can no longer be edited`,
      );
    }
  }

  private async getOwnedOrThrow(
    projectId: string,
    estimateId: string,
  ): Promise<estimates> {
    const estimate = await this.prisma.estimates.findFirst({
      where: { id: estimateId, project_id: projectId },
    });
    if (!estimate) {
      throw new NotFoundException(
        `Estimate ${estimateId} not found in project ${projectId}`,
      );
    }
    return estimate;
  }

  private async nextVersion(projectId: string): Promise<number> {
    const last = await this.prisma.estimates.findFirst({
      where: { project_id: projectId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    return (last?.version ?? 0) + 1;
  }

  private async nextSortOrder(estimateId: string): Promise<number> {
    const last = await this.prisma.boq_lines.findFirst({
      where: { estimate_id: estimateId },
      orderBy: { sort_order: 'desc' },
      select: { sort_order: true },
    });
    return (last?.sort_order ?? -1) + 1;
  }
}
