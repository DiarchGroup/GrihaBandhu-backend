import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { suppliers } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';

@Injectable()
export class SuppliersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
  ) {}

  findAll(organizationId: string): Promise<suppliers[]> {
    return this.prisma.suppliers.findMany({
      where: { organization_id: organizationId },
      orderBy: { name: 'asc' },
    });
  }

  findOne(id: string, organizationId: string): Promise<suppliers> {
    return this.getOwnedOrThrow(id, organizationId);
  }

  async create(
    dto: CreateSupplierDto,
    organizationId: string,
    actorUserId?: string,
  ): Promise<suppliers> {
    const created = await this.prisma.suppliers.create({
      data: {
        id: `supplier_${randomUUID()}`,
        organization_id: organizationId,
        name: dto.name,
        contact_info: dto.contactInfo ?? '',
      },
    });
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'supplier.create',
      resourceType: 'suppliers',
      resourceId: created.id,
      afterJson: created,
    });
    return created;
  }

  async update(
    id: string,
    organizationId: string,
    dto: UpdateSupplierDto,
    actorUserId?: string,
  ): Promise<suppliers> {
    const before = await this.getOwnedOrThrow(id, organizationId);
    const updated = await this.prisma.suppliers.update({
      where: { id, organization_id: organizationId },
      data: {
        name: dto.name,
        contact_info: dto.contactInfo,
      },
    });
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'supplier.update',
      resourceType: 'suppliers',
      resourceId: id,
      beforeJson: before,
      afterJson: updated,
    });
    return updated;
  }

  async remove(
    id: string,
    organizationId: string,
    actorUserId?: string,
  ): Promise<suppliers> {
    const before = await this.getOwnedOrThrow(id, organizationId);
    // materials.supplier_id is ON DELETE SET NULL, so removing a supplier
    // never blocks on referencing materials — it just detaches them.
    const removed = await this.prisma.suppliers.delete({
      where: { id, organization_id: organizationId },
    });
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'supplier.delete',
      resourceType: 'suppliers',
      resourceId: id,
      beforeJson: before,
    });
    return removed;
  }

  private async getOwnedOrThrow(
    id: string,
    organizationId: string,
  ): Promise<suppliers> {
    const supplier = await this.prisma.suppliers.findFirst({
      where: { id, organization_id: organizationId },
    });
    if (!supplier) {
      throw new NotFoundException(`Supplier ${id} not found`);
    }
    return supplier;
  }
}
