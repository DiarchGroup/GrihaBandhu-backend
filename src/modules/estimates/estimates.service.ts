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
import { Prisma, boq_lines, estimates } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { BoqCalculatorService } from '../boq/boq-calculator.service';
import { BoqTotalsService } from '../boq/boq-totals.service';
import { MaterialsService } from '../materials/materials.service';
import { AddEstimateItemDto } from './dto/add-estimate-item.dto';

@Injectable()
export class EstimatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly auditLogService: AuditLogService,
    private readonly materialsService: MaterialsService,
    private readonly boqCalculator: BoqCalculatorService,
    private readonly boqTotals: BoqTotalsService,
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
