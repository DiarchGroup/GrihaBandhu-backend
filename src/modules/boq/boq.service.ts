import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { MaterialsService } from '../materials/materials.service';
import { BoqCalculatorService } from './boq-calculator.service';
import { CreateBoqLineDto } from './dto/create-boq-line.dto';
import { UpdateBoqLineDto } from './dto/update-boq-line.dto';

const GST_RATE = 0.18;

@Injectable()
export class BoqService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly auditLogService: AuditLogService,
    private readonly materialsService: MaterialsService,
    private readonly boqCalculator: BoqCalculatorService,
  ) {}

  private async buildBoqResponse(projectId: string) {
    // Draft estimate items (Phase 2, status: 'DRAFT') are excluded — they
    // only join the BOQ once an estimate is approved (Phase 6). Every
    // pre-existing row defaults to 'APPROVED', so this filter changes
    // nothing for data written before this change.
    const lines = await this.prisma.boq_lines.findMany({
      where: { project_id: projectId, status: 'APPROVED' },
      orderBy: { sort_order: 'asc' },
    });

    // Subtotal is always recomputed from each line's current columns (not
    // read from the stored taxable_amount_inr snapshot) — see the schema
    // comment on boq_lines.
    const subtotal = this.boqCalculator.subtotalFor(
      lines.map((line) => ({
        quantity: line.quantity,
        unitRateInr: line.unit_rate_inr,
        wastagePercent: line.wastage_percent,
        marginPercent: line.margin_percent,
        discountPercent: line.discount_percent,
      })),
    );
    const gst = Math.round(subtotal * GST_RATE);
    const grandTotal = subtotal + gst;

    return { lines, subtotal, gst, grandTotal };
  }

  async getBoqForProject(projectId: string, scope: ProjectAccessScope) {
    // Confirms the project is accessible to the caller before touching any
    // of its child data.
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    return this.buildBoqResponse(projectId);
  }

  async updateLineQuantity(
    projectId: string,
    scope: ProjectAccessScope,
    lineId: string,
    dto: UpdateBoqLineDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    const existing = await this.prisma.boq_lines.findFirst({
      where: { id: lineId, project_id: projectId },
    });
    if (!existing) {
      throw new NotFoundException(
        `BOQ line ${lineId} not found in project ${projectId}`,
      );
    }

    // wastage/margin/discount are optional on the DTO — an unspecified field
    // keeps the line's current value rather than resetting to 0.
    const wastagePercent = dto.wastagePercent ?? existing.wastage_percent;
    const marginPercent = dto.marginPercent ?? existing.margin_percent;
    const discountPercent = dto.discountPercent ?? existing.discount_percent;
    const { taxableAmountInr, calculationVersion, rateSnapshot } =
      this.boqCalculator.computeLine({
        quantity: dto.quantity,
        unitRateInr: existing.unit_rate_inr,
        wastagePercent,
        marginPercent,
        discountPercent,
      });

    await this.prisma.boq_lines.update({
      where: { id: lineId },
      data: {
        quantity: dto.quantity,
        wastage_percent: wastagePercent,
        margin_percent: marginPercent,
        discount_percent: discountPercent,
        taxable_amount_inr: taxableAmountInr,
        calculation_version: calculationVersion,
        rate_snapshot_json: rateSnapshot as Prisma.InputJsonValue,
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'boq.update_quantity',
      resourceType: 'boq_lines',
      resourceId: lineId,
      afterJson: {
        quantity: dto.quantity,
        wastagePercent,
        marginPercent,
        discountPercent,
      },
    });

    return this.buildBoqResponse(projectId);
  }

  async addLine(
    projectId: string,
    scope: ProjectAccessScope,
    dto: CreateBoqLineDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    // Reuses MaterialsService's tenant-visibility rule, scoped to the
    // *project's* organization (not the caller's) — a platform admin adding
    // to org X's project only ever sees org X's + shared catalog, never
    // another tenant's private materials. findOne() 404s identically for
    // "doesn't exist" and "not visible," so this can't enumerate another
    // org's catalog.
    const material = await this.materialsService.findOne(dto.materialId, {
      organizationId: project.organization_id,
    });

    const sortOrder = await this.nextSortOrder(projectId);
    const wastagePercent = dto.wastagePercent ?? 0;
    const marginPercent = dto.marginPercent ?? 0;
    const discountPercent = dto.discountPercent ?? 0;
    const { taxableAmountInr, calculationVersion, rateSnapshot } =
      this.boqCalculator.computeLine({
        quantity: dto.quantity,
        unitRateInr: material.rate_inr,
        wastagePercent,
        marginPercent,
        discountPercent,
      });

    const created = await this.prisma.boq_lines.create({
      data: {
        id: `boq_line_${randomUUID()}`,
        project_id: projectId,
        material_id: material.id,
        label: material.name,
        category: material.category,
        quantity: dto.quantity,
        unit_rate_inr: material.rate_inr, // server-derived, never client-supplied
        unit: material.unit,
        sort_order: sortOrder,
        wastage_percent: wastagePercent,
        margin_percent: marginPercent,
        discount_percent: discountPercent,
        taxable_amount_inr: taxableAmountInr,
        calculation_version: calculationVersion,
        rate_snapshot_json: rateSnapshot as Prisma.InputJsonValue,
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'boq.add_line',
      resourceType: 'boq_lines',
      resourceId: created.id,
      afterJson: created,
    });

    return this.buildBoqResponse(projectId);
  }

  private async nextSortOrder(projectId: string): Promise<number> {
    const last = await this.prisma.boq_lines.findFirst({
      where: { project_id: projectId },
      orderBy: { sort_order: 'desc' },
      select: { sort_order: true },
    });
    return (last?.sort_order ?? -1) + 1;
  }

  async removeLine(
    projectId: string,
    scope: ProjectAccessScope,
    lineId: string,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    const existing = await this.prisma.boq_lines.findFirst({
      where: { id: lineId, project_id: projectId },
    });
    if (!existing) {
      throw new NotFoundException(
        `BOQ line ${lineId} not found in project ${projectId}`,
      );
    }

    await this.prisma.boq_lines.delete({ where: { id: lineId } });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'boq.remove_line',
      resourceType: 'boq_lines',
      resourceId: lineId,
      beforeJson: existing,
    });

    return this.buildBoqResponse(projectId);
  }
}
