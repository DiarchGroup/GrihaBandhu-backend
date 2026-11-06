import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { suppliers } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';

function extractSupplierContact(contactInfo?: string | null) {
  const value = contactInfo ?? '';

  const email = value.match(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/
  )?.[0]?.toLowerCase();

  const phoneMatch = value.match(
    /(?<!\d)(?:\+?91[\s-]?)?[6-9](?:[\s-]?\d){9}(?!\d)/
  )?.[0];

  const phone = phoneMatch
    ?.replace(/\D/g, '')
    .replace(/^91(?=\d{10}$)/, '');

  return { phone, email };
}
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
  // ): Promise<suppliers> {
  //   const created = await this.prisma.suppliers.create({
    ): Promise<suppliers> {
    await this.assertNoDuplicate(
      dto.contactInfo,
      organizationId,
    );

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
    // const before = await this.getOwnedOrThrow(id, organizationId);
    // const updated = await this.prisma.suppliers.update({
        const before = await this.getOwnedOrThrow(id, organizationId);

    if (dto.contactInfo !== undefined) {
      await this.assertNoDuplicate(
        dto.contactInfo,
        organizationId,
        id,
      );
    }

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

  private async assertNoDuplicate(
    contactInfo: string | undefined,
    organizationId: string,
    excludeSupplierId?: string,
  ): Promise<void> {
    const newContact = extractSupplierContact(contactInfo);

    if (!newContact.phone && !newContact.email) {
      return;
    }

    const existingSuppliers = await this.prisma.suppliers.findMany({
      where: {
        organization_id: organizationId,
        ...(excludeSupplierId
          ? { id: { not: excludeSupplierId } }
          : {}),
      },
      select: {
        id: true,
        contact_info: true,
      },
    });

    const duplicate = existingSuppliers.some((supplier) => {
      const existingContact = extractSupplierContact(
        supplier.contact_info,
      );

      return (
        (!!newContact.phone &&
          existingContact.phone === newContact.phone) ||
        (!!newContact.email &&
          existingContact.email === newContact.email)
      );
    });

    if (duplicate) {
      throw new ConflictException(
        'Supplier already exists with the same phone number or email.',
      );
    }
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