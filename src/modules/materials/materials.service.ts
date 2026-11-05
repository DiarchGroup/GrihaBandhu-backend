import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, materials } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateMaterialDto } from './dto/create-material.dto';
import { UpdateMaterialDto } from './dto/update-material.dto';

// Structurally satisfied by AuthenticatedUser, so controllers pass the caller
// straight through. Read scoping must never be derived from organizationId
// alone: "no organization" is a normal state (a user mid-onboarding), and it
// must not widen the query the way a platform admin deliberately does.
export interface MaterialViewer {
  organizationId?: string;
  isPlatformAdmin?: boolean;
}

@Injectable()
export class MaterialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
  ) {}

  findAll(
    category?: string,
    viewer?: MaterialViewer,
    client: Pick<PrismaService, 'materials'> = this.prisma,
  ): Promise<materials[]> {
    return client.materials.findMany({
      where: {
        ...this.visibilityWhere(viewer),
        ...(category ? { category } : {}),
      },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
  }

  async findOne(
    id: string,
    viewer?: MaterialViewer,
    client: Pick<PrismaService, 'materials'> = this.prisma,
  ): Promise<materials> {
    const material = await client.materials.findFirst({
      where: { id, ...this.visibilityWhere(viewer) },
    });
    if (!material) {
      throw new NotFoundException(`Material ${id} not found`);
    }
    return material;
  }

  async create(
    dto: CreateMaterialDto,
    organizationId: string,
    actorUserId?: string,
  ): Promise<materials> {
    if (dto.supplierId) {
      await this.getOwnedSupplierOrThrow(dto.supplierId, organizationId);
    }
    await this.validateUniqueMaterialNameAndUnit(
      dto.name,
      dto.unit,
      organizationId,
    );
    const created = await this.prisma.materials.create({
      data: {
        id: `material_${randomUUID()}`,
        organization_id: organizationId,
        name: dto.name.trim(),
        category: dto.category,
        unit: dto.unit.trim(),
        rate_inr: dto.rateInr,
        selected: dto.selected ?? 0,
        description: dto.description ?? '',
        item_type: dto.itemType ?? 'MATERIAL',
        hsn_sac_code: dto.hsnSacCode,
        supplier_id: dto.supplierId,
      },
    });
    await this.prisma.material_rates.create({
      data: {
        id: `material_rate_${randomUUID()}`,
        material_id: created.id,
        rate_inr: created.rate_inr,
      },
    });
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'material.create',
      resourceType: 'materials',
      resourceId: created.id,
      afterJson: created,
    });
    return created;
  }

  async update(
    id: string,
    organizationId: string,
    dto: UpdateMaterialDto,
    actorUserId?: string,
  ): Promise<materials> {
    const before = await this.getOwnedOrThrow(id, organizationId);
    if (dto.supplierId) {
      await this.getOwnedSupplierOrThrow(dto.supplierId, organizationId);
    }

    // Check duplicate material name and unit only
    // when name or unit is being changed.
    if (dto.name !== undefined || dto.unit !== undefined) {
      await this.validateUniqueMaterialNameAndUnit(
        dto.name ?? before.name,
        dto.unit ?? before.unit,
        organizationId,
        id,
      );
    }
    // A rate change here is a direct catalog edit, not a new priced quote, so
    // it's recorded as history the same way addRate() does rather than
    // silently drifting the two out of sync.
    if (dto.rateInr !== undefined && dto.rateInr !== before.rate_inr) {
      await this.recordRateChange(id, dto.rateInr);
    }
    // organization_id is repeated in the write, not just the lookup above: the
    // tenant scope has to live in the statement that mutates, so a row that
    // stops being ours between the two can only miss (P2025 -> 404).
    const updated = await this.prisma.materials.update({
      where: { id, organization_id: organizationId },
      data: {
        name: dto.name?.trim(),
        category: dto.category,
        unit: dto.unit?.trim(),
        rate_inr: dto.rateInr,
        selected: dto.selected,
        description: dto.description,
        item_type: dto.itemType,
        hsn_sac_code: dto.hsnSacCode,
        supplier_id: dto.supplierId,
      },
    });
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'material.update',
      resourceType: 'materials',
      resourceId: id,
      beforeJson: before,
      afterJson: updated,
    });
    return updated;
  }

  // Rate history is append-only: the previously open-ended row is closed
  // (effective_to = now) and a new one starts, rather than editing rate_inr
  // in place — mirrors how material_rates is described in the product spec
  // ("rates have effective_from/effective_to").
  async addRate(
    id: string,
    organizationId: string,
    rateInr: number,
    actorUserId?: string,
  ): Promise<materials> {
    await this.getOwnedOrThrow(id, organizationId);
    await this.recordRateChange(id, rateInr);
    const updated = await this.prisma.materials.update({
      where: { id, organization_id: organizationId },
      data: { rate_inr: rateInr },
    });
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'material.rate.add',
      resourceType: 'material_rates',
      resourceId: id,
      afterJson: { rateInr },
    });
    return updated;
  }

  listRates(id: string, organizationId: string) {
    return this.getOwnedOrThrow(id, organizationId).then(() =>
      this.prisma.material_rates.findMany({
        where: { material_id: id },
        orderBy: { effective_from: 'desc' },
      }),
    );
  }

  private async recordRateChange(
    materialId: string,
    rateInr: number,
  ): Promise<void> {
    const now = new Date();
    await this.prisma.material_rates.updateMany({
      where: { material_id: materialId, effective_to: null },
      data: { effective_to: now },
    });
    await this.prisma.material_rates.create({
      data: {
        id: `material_rate_${randomUUID()}`,
        material_id: materialId,
        rate_inr: rateInr,
        effective_from: now,
      },
    });
  }

  private async getOwnedSupplierOrThrow(
    supplierId: string,
    organizationId: string,
  ): Promise<void> {
    const supplier = await this.prisma.suppliers.findFirst({
      where: { id: supplierId, organization_id: organizationId },
    });
    if (!supplier) {
      throw new NotFoundException(`Supplier ${supplierId} not found`);
    }
  }

  async remove(
    id: string,
    organizationId: string,
    actorUserId?: string,
  ): Promise<materials> {
    const before = await this.getOwnedOrThrow(id, organizationId);

    // boq_lines.material_id is ON DELETE NO ACTION, so deleting a referenced
    // material surfaces as Prisma P2003 -> 500. Refuse with a 409 instead: a
    // priced BOQ line must keep pointing at the material it came from.
    const referencingLines = await this.prisma.boq_lines.count({
      where: { material_id: id },
    });
    if (referencingLines > 0) {
      throw new ConflictException(
        `Material ${id} is used by ${referencingLines} BOQ line(s) and cannot be deleted`,
      );
    }

    // The count above is only for the specific message — the FK is the real
    // guard, since a BOQ line can be inserted between the count and the
    // delete. Map that race to the same 409, not a 500.
    // ponytail: no SELECT ... FOR UPDATE / serializable retry; the DB
    // constraint already makes the wrong outcome impossible, and this only
    // shapes the status code.
    let removed: materials;
    try {
      removed = await this.prisma.materials.delete({
        where: { id, organization_id: organizationId },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException(
          `Material ${id} is used by a BOQ line and cannot be deleted`,
        );
      }
      throw error;
    }
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'material.delete',
      resourceType: 'materials',
      resourceId: id,
      beforeJson: before,
    });
    return removed;
  }

  // Reads see the caller's own catalog plus the shared platform rows
  // (organization_id IS NULL). Only an explicit platform admin sees every
  // tenant's catalog; a caller with no organization is narrowed to the shared
  // rows, never widened to all of them.
  private visibilityWhere(viewer?: MaterialViewer): Prisma.materialsWhereInput {
    if (viewer?.isPlatformAdmin) {
      return {};
    }
    if (!viewer?.organizationId) {
      return { organization_id: null };
    }
    return {
      OR: [
        { organization_id: viewer.organizationId },
        { organization_id: null },
      ],
    };
  }

  // Prevent duplicate material names with the same unit
  // within the same organization.
  private async validateUniqueMaterialNameAndUnit(
    name: string,
    unit: string,
    organizationId: string,
    excludeMaterialId?: string,
  ): Promise<void> {
    const normalizedName = name.trim();
    const normalizedUnit = unit.trim();

    const existingMaterial = await this.prisma.materials.findFirst({
      where: {
        organization_id: organizationId,
        name: {
          equals: normalizedName,
          mode: 'insensitive',
        },
        unit: {
          equals: normalizedUnit,
          mode: 'insensitive',
        },
        ...(excludeMaterialId ? { id: { not: excludeMaterialId } } : {}),
      },
    });

    if (existingMaterial) {
      throw new ConflictException(
        `Material "${normalizedName}" with unit "${normalizedUnit}" already exists`,
      );
    }
  }

  // Writes are restricted to rows the organization owns. Another tenant's row
  // and a shared platform row are both a 404, never a 403 — existence itself
  // is not disclosed.
  private async getOwnedOrThrow(
    id: string,
    organizationId: string,
  ): Promise<materials> {
    const material = await this.prisma.materials.findFirst({
      where: { id, organization_id: organizationId },
    });
    if (!material) {
      throw new NotFoundException(`Material ${id} not found`);
    }
    return material;
  }
}
