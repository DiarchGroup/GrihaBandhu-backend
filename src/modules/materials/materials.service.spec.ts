import { describe, it, expect, jest } from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { MaterialsService } from './materials.service';

function serviceWith(prisma: Partial<Record<string, unknown>>) {
  const auditRecord = jest.fn();
  const audit = { record: auditRecord } as unknown as AuditLogService;
  const service = new MaterialsService(
    prisma as unknown as PrismaService,
    audit,
  );
  return { service, auditRecord };
}

// The two branches that turn into a cross-tenant write or a 500 if they break.
describe('MaterialsService write guards', () => {
  it('404s when the material belongs to another organization', async () => {
    const { service } = serviceWith({
      materials: {
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn(),
      },
    });

    await expect(
      service.update('material_other_org', 'org_mine', { rateInr: 1 }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('409s instead of a FK error when BOQ lines reference the material', async () => {
    const del = jest.fn();
    const { service } = serviceWith({
      materials: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'material_1', organization_id: 'org_mine' }),
        delete: del,
      },
      boq_lines: { count: jest.fn().mockResolvedValue(3) },
    });

    await expect(
      service.remove('material_1', 'org_mine'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(del).not.toHaveBeenCalled();
  });

  it('409s when a BOQ line is inserted between the count and the delete', async () => {
    const { service } = serviceWith({
      materials: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'material_1', organization_id: 'org_mine' }),
        delete: jest.fn().mockRejectedValue(
          new Prisma.PrismaClientKnownRequestError('FK violation', {
            code: 'P2003',
            clientVersion: 'test',
          }),
        ),
      },
      boq_lines: { count: jest.fn().mockResolvedValue(0) },
    });

    await expect(
      service.remove('material_1', 'org_mine'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('deletes when nothing references the material', async () => {
    const removed = { id: 'material_1', organization_id: 'org_mine' };
    const { service } = serviceWith({
      materials: {
        findFirst: jest.fn().mockResolvedValue(removed),
        delete: jest.fn().mockResolvedValue(removed),
      },
      boq_lines: { count: jest.fn().mockResolvedValue(0) },
    });

    await expect(service.remove('material_1', 'org_mine')).resolves.toBe(
      removed,
    );
  });
});

describe('MaterialsService read scoping', () => {
  // Asserts the SQL filter itself, not a row set — the leak this guards
  // against is a `where` that silently widens to every tenant.
  async function whereFor(viewer?: {
    organizationId?: string;
    isPlatformAdmin?: boolean;
  }) {
    let captured: Prisma.materialsWhereInput | undefined;
    const findMany = jest.fn((args: Prisma.materialsFindManyArgs) => {
      captured = args.where;
      return Promise.resolve([]);
    });
    const { service } = serviceWith({ materials: { findMany } });

    await service.findAll(undefined, viewer);
    return captured;
  }

  it('narrows a caller with no organization to the shared platform rows', async () => {
    expect(await whereFor({ organizationId: undefined })).toEqual({
      organization_id: null,
    });
  });

  it('narrows an unidentified caller the same way', async () => {
    expect(await whereFor()).toEqual({ organization_id: null });
  });

  it('scopes an organization member to its own rows plus shared rows', async () => {
    expect(await whereFor({ organizationId: 'org_mine' })).toEqual({
      OR: [{ organization_id: 'org_mine' }, { organization_id: null }],
    });
  });

  it('lets a platform admin see every catalog', async () => {
    expect(await whereFor({ isPlatformAdmin: true })).toEqual({});
  });
});

describe('MaterialsService supplier ownership', () => {
  it('404s on create when supplierId belongs to another organization', async () => {
    const create = jest.fn();
    const { service } = serviceWith({
      suppliers: { findFirst: jest.fn().mockResolvedValue(null) },
      materials: { create },
    });

    await expect(
      service.create(
        {
          name: 'Steel',
          category: 'steel',
          unit: 'kg',
          rateInr: 80,
          supplierId: 'supplier_other',
        },
        'org_mine',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(create).not.toHaveBeenCalled();
  });

  it('creates with item_type/hsn_sac_code/supplier_id when supplier is owned, and seeds rate history', async () => {
    const created = { id: 'material_1', rate_inr: 80 };
    const materialsCreate = jest.fn().mockResolvedValue(created);
    const rateCreate = jest.fn();
    const { service } = serviceWith({
      suppliers: {
        findFirst: jest.fn().mockResolvedValue({ id: 'supplier_1' }),
      },
      materials: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: materialsCreate,
      },
      material_rates: { create: rateCreate },
    });

    await service.create(
      {
        name: 'Steel',
        category: 'steel',
        unit: 'kg',
        rateInr: 80,
        itemType: 'LABOR',
        hsnSacCode: '7214',
        supplierId: 'supplier_1',
      },
      'org_mine',
    );

    const [[createArgs]] = materialsCreate.mock.calls as [
      [Prisma.materialsCreateArgs],
    ];
    expect(createArgs.data.item_type).toBe('LABOR');
    expect(createArgs.data.hsn_sac_code).toBe('7214');
    expect(createArgs.data.supplier_id).toBe('supplier_1');

    const [[rateArgs]] = rateCreate.mock.calls as [
      [Prisma.material_ratesCreateArgs],
    ];
    expect(rateArgs.data.material_id).toBe('material_1');
    expect(rateArgs.data.rate_inr).toBe(80);
  });

  it('404s on update when supplierId belongs to another organization', async () => {
    const update = jest.fn();
    const { service } = serviceWith({
      materials: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'material_1',
          organization_id: 'org_mine',
          rate_inr: 80,
        }),
        update,
      },
      suppliers: { findFirst: jest.fn().mockResolvedValue(null) },
    });

    await expect(
      service.update('material_1', 'org_mine', {
        supplierId: 'supplier_other',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('MaterialsService rate history', () => {
  it('closes the open rate row and starts a new one when the catalog rate changes on update', async () => {
    const updateMany = jest.fn();
    const rateCreate = jest.fn();
    const { service } = serviceWith({
      materials: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'material_1',
          organization_id: 'org_mine',
          rate_inr: 80,
        }),
        update: jest.fn().mockResolvedValue({ id: 'material_1', rate_inr: 95 }),
      },
      material_rates: { updateMany, create: rateCreate },
    });

    await service.update('material_1', 'org_mine', { rateInr: 95 });

    const [[updateManyArgs]] = updateMany.mock.calls as [
      [Prisma.material_ratesUpdateManyArgs],
    ];
    expect(updateManyArgs.where).toEqual({
      material_id: 'material_1',
      effective_to: null,
    });

    const [[rateArgs]] = rateCreate.mock.calls as [
      [Prisma.material_ratesCreateArgs],
    ];
    expect(rateArgs.data.material_id).toBe('material_1');
    expect(rateArgs.data.rate_inr).toBe(95);
  });

  it('does not touch rate history on update when rateInr is unchanged', async () => {
    const updateMany = jest.fn();
    const { service } = serviceWith({
      materials: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'material_1',
          organization_id: 'org_mine',
          rate_inr: 80,
        }),
        update: jest.fn().mockResolvedValue({ id: 'material_1', rate_inr: 80 }),
      },
      material_rates: { updateMany },
    });

    await service.update('material_1', 'org_mine', { rateInr: 80 });

    expect(updateMany).not.toHaveBeenCalled();
  });

  it('addRate 404s through the same ownership check as update, before touching rate history', async () => {
    const updateMany = jest.fn();
    const { service } = serviceWith({
      materials: { findFirst: jest.fn().mockResolvedValue(null) },
      material_rates: { updateMany },
    });

    await expect(
      service.addRate('material_1', 'org_mine', 100),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('listRates 404s when the material is not owned by the organization', async () => {
    const findMany = jest.fn();
    const { service } = serviceWith({
      materials: { findFirst: jest.fn().mockResolvedValue(null) },
      material_rates: { findMany },
    });

    await expect(
      service.listRates('material_1', 'org_mine'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findMany).not.toHaveBeenCalled();
  });
});
