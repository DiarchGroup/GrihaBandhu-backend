import { NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { MaterialsService } from '../materials/materials.service';
import { BoqService } from './boq.service';

const SCOPE = { type: 'ALL' as const };
const PROJECT = { id: 'project_1', organization_id: 'org_1' };
const MATERIAL = {
  id: 'material_1',
  name: 'OPC 53 Grade Cement',
  category: 'cement',
  unit: 'bag',
  rate_inr: 420,
};

describe('BoqService addLine/removeLine', () => {
  function serviceWith(overrides: {
    prisma?: Partial<Record<string, unknown>>;
    getAccessibleProject?: jest.Mock;
    findOneMaterial?: jest.Mock;
  }) {
    const auditRecord = jest.fn();
    const audit = { record: auditRecord } as unknown as AuditLogService;
    const getAccessibleProject =
      overrides.getAccessibleProject ?? jest.fn().mockResolvedValue(PROJECT);
    const projectAccessResolver = {
      getAccessibleProject,
    } as unknown as ProjectAccessResolver;
    const findOneMaterial =
      overrides.findOneMaterial ?? jest.fn().mockResolvedValue(MATERIAL);
    const materialsService = {
      findOne: findOneMaterial,
    } as unknown as MaterialsService;
    const prisma = (overrides.prisma ?? {}) as unknown as PrismaService;

    const service = new BoqService(
      prisma,
      projectAccessResolver,
      audit,
      materialsService,
    );
    return {
      service,
      auditRecord,
      getAccessibleProject,
      findOneMaterial,
    };
  }

  it('addLine derives label/category/unit/rate from the material, not the DTO', async () => {
    const create = jest.fn((args: Prisma.boq_linesCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const { service, auditRecord } = serviceWith({
      prisma: {
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([]),
          create,
        },
      },
    });

    await service.addLine(
      'project_1',
      SCOPE,
      { materialId: 'material_1', quantity: 10 },
      'user_1',
    );

    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.label).toBe(MATERIAL.name);
    expect(createArgs.data.category).toBe(MATERIAL.category);
    expect(createArgs.data.unit).toBe(MATERIAL.unit);
    expect(createArgs.data.unit_rate_inr).toBe(MATERIAL.rate_inr);
    expect(createArgs.data.sort_order).toBe(0);
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'boq.add_line' }),
    );
  });

  it('addLine sets sort_order to previous max + 1', async () => {
    const create = jest.fn((args: Prisma.boq_linesCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const { service } = serviceWith({
      prisma: {
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue({ sort_order: 4 }),
          findMany: jest.fn().mockResolvedValue([]),
          create,
        },
      },
    });

    await service.addLine('project_1', SCOPE, {
      materialId: 'material_1',
      quantity: 1,
    });

    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.sort_order).toBe(5);
  });

  it('addLine propagates the access-check failure before touching materials/boq_lines', async () => {
    const findOneMaterial = jest.fn();
    const boqCreate = jest.fn();
    const { service } = serviceWith({
      getAccessibleProject: jest
        .fn()
        .mockRejectedValue(new NotFoundException('nope')),
      findOneMaterial,
      prisma: { boq_lines: { create: boqCreate } },
    });

    await expect(
      service.addLine('project_1', SCOPE, {
        materialId: 'material_1',
        quantity: 1,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findOneMaterial).not.toHaveBeenCalled();
    expect(boqCreate).not.toHaveBeenCalled();
  });

  it('addLine propagates a not-found/not-visible material without creating a line', async () => {
    const boqCreate = jest.fn();
    const { service } = serviceWith({
      findOneMaterial: jest
        .fn()
        .mockRejectedValue(new NotFoundException('nope')),
      prisma: { boq_lines: { create: boqCreate } },
    });

    await expect(
      service.addLine('project_1', SCOPE, {
        materialId: 'material_missing',
        quantity: 1,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(boqCreate).not.toHaveBeenCalled();
  });

  it('removeLine deletes an owned line and records the audit log', async () => {
    const existing = { id: 'boq_line_1', project_id: 'project_1' };
    const del = jest.fn().mockResolvedValue(existing);
    const { service, auditRecord } = serviceWith({
      prisma: {
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(existing),
          findMany: jest.fn().mockResolvedValue([]),
          delete: del,
        },
      },
    });

    await service.removeLine('project_1', SCOPE, 'boq_line_1', 'user_1');

    expect(del).toHaveBeenCalledWith({ where: { id: 'boq_line_1' } });
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'boq.remove_line',
        beforeJson: existing,
      }),
    );
  });

  it('removeLine 404s when the line does not belong to the project', async () => {
    const del = jest.fn();
    const { service } = serviceWith({
      prisma: {
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(null),
          delete: del,
        },
      },
    });

    await expect(
      service.removeLine('project_1', SCOPE, 'boq_line_other_project'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(del).not.toHaveBeenCalled();
  });

  it('removeLine propagates the access-check failure before touching boq_lines', async () => {
    const findFirst = jest.fn();
    const { service } = serviceWith({
      getAccessibleProject: jest
        .fn()
        .mockRejectedValue(new NotFoundException('nope')),
      prisma: { boq_lines: { findFirst } },
    });

    await expect(
      service.removeLine('project_1', SCOPE, 'boq_line_1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('getBoqForProject only includes APPROVED lines, excluding draft estimate items', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const { service } = serviceWith({
      prisma: { boq_lines: { findMany } },
    });

    await service.getBoqForProject('project_1', SCOPE);

    const [[findManyArgs]] = findMany.mock.calls as [
      [Prisma.boq_linesFindManyArgs],
    ];
    expect(findManyArgs.where).toEqual({
      project_id: 'project_1',
      status: 'APPROVED',
    });
  });
});
