import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { MaterialsService } from './materials.service';

// The two branches that turn into a cross-tenant write or a 500 if they break.
describe('MaterialsService write guards', () => {
  const audit = { record: jest.fn() } as unknown as AuditLogService;

  function serviceWith(prisma: Partial<Record<string, unknown>>) {
    return new MaterialsService(prisma as unknown as PrismaService, audit);
  }

  it('404s when the material belongs to another organization', async () => {
    const service = serviceWith({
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
    const service = serviceWith({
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
    const service = serviceWith({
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
    const service = serviceWith({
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
  const audit = { record: jest.fn() } as unknown as AuditLogService;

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
    const service = new MaterialsService(
      { materials: { findMany } } as unknown as PrismaService,
      audit,
    );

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
