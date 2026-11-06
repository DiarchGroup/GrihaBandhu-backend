import { describe, expect, it, jest } from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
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
    const findMany = jest
      .fn<(args: Prisma.suppliersFindManyArgs) => Promise<never[]>>()
      .mockResolvedValue([]);

    const { service } = serviceWith({
      suppliers: { findMany },
    });

    await service.findAll('org_mine');

    const findManyArgs = findMany.mock.calls[0][0];

    expect(findManyArgs.where).toEqual({
      organization_id: 'org_mine',
    });
  });

  it('404s when the supplier belongs to another organization', async () => {
    const update = jest.fn();

    const findFirst = jest
      .fn<(args: Prisma.suppliersFindFirstArgs) => Promise<null>>()
      .mockResolvedValue(null);

    const { service } = serviceWith({
      suppliers: {
        findFirst,
        update,
      },
    });

    await expect(
      service.update('supplier_other', 'org_mine', {
        name: 'New Name',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(update).not.toHaveBeenCalled();
  });

  it('creates a supplier scoped to the caller organization and audit-logs it', async () => {
    const created = {
      id: 'supplier_1',
      organization_id: 'org_mine',
      name: 'Acme',
    };

    const create = jest
      .fn<(args: Prisma.suppliersCreateArgs) => Promise<typeof created>>()
      .mockResolvedValue(created);

    const { service, auditRecord } = serviceWith({
      suppliers: { create },
    });

    const result = await service.create({ name: 'Acme' }, 'org_mine', 'user_1');

    const createArgs = create.mock.calls[0][0];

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

  it('rejects creating a supplier with an existing phone number', async () => {
    const existingSuppliers: {
      id: string;
      contact_info: string | null;
    }[] = [
      {
        id: 'supplier_existing',
        contact_info: 'Phone: 9876543210',
      },
    ];

    const findMany = jest
      .fn<
        (
          args: Prisma.suppliersFindManyArgs,
        ) => Promise<typeof existingSuppliers>
      >()
      .mockResolvedValue(existingSuppliers);

    const create = jest.fn();

    const { service } = serviceWith({
      suppliers: {
        findMany,
        create,
      },
    });

    await expect(
      service.create(
        {
          name: 'Another Supplier',
          contactInfo: 'Phone: 9876543210',
        },
        'org_mine',
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(create).not.toHaveBeenCalled();
  });

  it('rejects creating a supplier with an existing email', async () => {
    const existingSuppliers: {
      id: string;
      contact_info: string | null;
    }[] = [
      {
        id: 'supplier_existing',
        contact_info: 'Email: supplier@gmail.com',
      },
    ];

    const findMany = jest
      .fn<
        (
          args: Prisma.suppliersFindManyArgs,
        ) => Promise<typeof existingSuppliers>
      >()
      .mockResolvedValue(existingSuppliers);

    const create = jest.fn();

    const { service } = serviceWith({
      suppliers: {
        findMany,
        create,
      },
    });

    await expect(
      service.create(
        {
          name: 'Another Supplier',
          contactInfo: 'Email: supplier@gmail.com',
        },
        'org_mine',
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(create).not.toHaveBeenCalled();
  });

  it('removes a supplier without checking material references (ON DELETE SET NULL)', async () => {
    const found = {
      id: 'supplier_1',
      organization_id: 'org_mine',
    };

    const del = jest
      .fn<(args: Prisma.suppliersDeleteArgs) => Promise<typeof found>>()
      .mockResolvedValue(found);

    const findFirst = jest
      .fn<(args: Prisma.suppliersFindFirstArgs) => Promise<typeof found>>()
      .mockResolvedValue(found);

    const { service } = serviceWith({
      suppliers: {
        findFirst,
        delete: del,
      },
    });

    await expect(service.remove('supplier_1', 'org_mine')).resolves.toBe(found);

    expect(del).toHaveBeenCalledWith({
      where: {
        id: 'supplier_1',
        organization_id: 'org_mine',
      },
    });
  });
});
