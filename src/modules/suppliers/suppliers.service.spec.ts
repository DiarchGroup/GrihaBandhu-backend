import { NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { SuppliersService } from './suppliers.service';

function serviceWith(prisma: Partial<Record<string, unknown>>) {
  const auditRecord = jest.fn();
  const audit = { record: auditRecord } as unknown as AuditLogService;
  const service = new SuppliersService(
    prisma as unknown as PrismaService,
    audit,
  );
  return { service, auditRecord };
}

describe('SuppliersService', () => {
  it('scopes findAll to the caller organization', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const { service } = serviceWith({ suppliers: { findMany } });

    await service.findAll('org_mine');

    const [[findManyArgs]] = findMany.mock.calls as [
      [Prisma.suppliersFindManyArgs],
    ];
    expect(findManyArgs.where).toEqual({ organization_id: 'org_mine' });
  });

  it('404s when the supplier belongs to another organization', async () => {
    const update = jest.fn();
    const { service } = serviceWith({
      suppliers: { findFirst: jest.fn().mockResolvedValue(null), update },
    });

    await expect(
      service.update('supplier_other', 'org_mine', { name: 'New Name' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(update).not.toHaveBeenCalled();
  });

  it('creates a supplier scoped to the caller organization and audit-logs it', async () => {
    const created = {
      id: 'supplier_1',
      organization_id: 'org_mine',
      name: 'Acme',
    };
    const create = jest.fn().mockResolvedValue(created);
    const { service, auditRecord } = serviceWith({ suppliers: { create } });

    const result = await service.create({ name: 'Acme' }, 'org_mine', 'user_1');

    const [[createArgs]] = create.mock.calls as [[Prisma.suppliersCreateArgs]];
    expect(createArgs.data.organization_id).toBe('org_mine');
    expect(createArgs.data.name).toBe('Acme');
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'supplier.create',
        resourceId: 'supplier_1',
      }),
    );
    expect(result).toBe(created);
  });

  it('removes a supplier without checking material references (ON DELETE SET NULL)', async () => {
    const found = { id: 'supplier_1', organization_id: 'org_mine' };
    const del = jest.fn().mockResolvedValue(found);
    const { service } = serviceWith({
      suppliers: { findFirst: jest.fn().mockResolvedValue(found), delete: del },
    });

    await expect(service.remove('supplier_1', 'org_mine')).resolves.toBe(found);
    expect(del).toHaveBeenCalledWith({
      where: { id: 'supplier_1', organization_id: 'org_mine' },
    });
  });
});
