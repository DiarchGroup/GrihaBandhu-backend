import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { BoqCalculatorService } from '../boq/boq-calculator.service';
import { BoqTotalsService } from '../boq/boq-totals.service';
import { MaterialsService } from '../materials/materials.service';
import { EstimatesService } from './estimates.service';

const SCOPE = { type: 'ALL' as const };
const PROJECT = { id: 'project_1', organization_id: 'org_1' };
const DRAFT_ESTIMATE = {
  id: 'estimate_1',
  project_id: 'project_1',
  version: 1,
  status: 'DRAFT',
};
const APPROVED_ESTIMATE = { ...DRAFT_ESTIMATE, status: 'APPROVED' };
const MATERIAL = {
  id: 'material_1',
  name: 'OPC 53 Grade Cement',
  category: 'cement',
  unit: 'bag',
  rate_inr: 420,
  hsn_sac_code: '2523',
};
// BoqTotalsService's own logic is tested in boq-totals.service.spec.ts —
// EstimatesService's tests only need to know withTotals() spreads whatever
// this returns alongside the items list.
const ZERO_TOTALS = {
  subtotal: 0,
  cgst: 0,
  sgst: 0,
  igst: 0,
  gst: 0,
  grandTotal: 0,
};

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
  const boqTotals = {
    computeTotals: jest.fn().mockResolvedValue(ZERO_TOTALS),
  } as unknown as BoqTotalsService;

  const service = new EstimatesService(
    prisma,
    projectAccessResolver,
    audit,
    materialsService,
    new BoqCalculatorService(),
    boqTotals,
  );
  return { service, auditRecord, getAccessibleProject, findOneMaterial };
}

describe('EstimatesService.createDraft', () => {
  it('starts at version 1 when the project has no estimates yet', async () => {
    const create = jest.fn((args: Prisma.estimatesCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const { service, auditRecord } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(null), create },
      },
    });

    await service.createDraft('project_1', SCOPE, 'user_1');

    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.version).toBe(1);
    expect(createArgs.data.project_id).toBe('project_1');
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'estimate.create' }),
    );
  });

  it('increments version from the previous max', async () => {
    const create = jest.fn((args: Prisma.estimatesCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const { service } = serviceWith({
      prisma: {
        estimates: {
          findFirst: jest.fn().mockResolvedValue({ version: 3 }),
          create,
        },
      },
    });

    await service.createDraft('project_1', SCOPE);

    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.version).toBe(4);
  });

  it('propagates the access-check failure before touching estimates', async () => {
    const create = jest.fn();
    const { service } = serviceWith({
      getAccessibleProject: jest
        .fn()
        .mockRejectedValue(new NotFoundException('nope')),
      prisma: { estimates: { create } },
    });

    await expect(
      service.createDraft('project_1', SCOPE),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('EstimatesService.findOne', () => {
  it('404s when the estimate does not belong to the project', async () => {
    const { service } = serviceWith({
      prisma: { estimates: { findFirst: jest.fn().mockResolvedValue(null) } },
    });

    await expect(
      service.findOne('project_1', SCOPE, 'estimate_other'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns the estimate with its draft items ordered by sort_order', async () => {
    const items = [{ id: 'boq_line_1', sort_order: 0 }];
    const { service } = serviceWith({
      prisma: {
        estimates: {
          findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE),
        },
        boq_lines: { findMany: jest.fn().mockResolvedValue(items) },
      },
    });

    const result = await service.findOne('project_1', SCOPE, 'estimate_1');

    expect(result.items).toBe(items);
    expect(result.id).toBe('estimate_1');
  });
});

describe('EstimatesService.addItem', () => {
  it('400s when neither materialId nor the full custom set is given', async () => {
    const boqCreate = jest.fn();
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        boq_lines: { create: boqCreate },
      },
    });

    await expect(
      service.addItem('project_1', SCOPE, 'estimate_1', { quantity: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(boqCreate).not.toHaveBeenCalled();
  });

  it('400s when both materialId and custom fields are given', async () => {
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
      },
    });

    await expect(
      service.addItem('project_1', SCOPE, 'estimate_1', {
        materialId: 'material_1',
        customLabel: 'x',
        customCategory: 'x',
        customUnit: 'x',
        customRateInr: 1,
        quantity: 1,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('409s when the estimate is no longer a draft', async () => {
    const boqCreate = jest.fn();
    const { service } = serviceWith({
      prisma: {
        estimates: {
          findFirst: jest.fn().mockResolvedValue(APPROVED_ESTIMATE),
        },
        boq_lines: { create: boqCreate },
      },
    });

    await expect(
      service.addItem('project_1', SCOPE, 'estimate_1', {
        materialId: 'material_1',
        quantity: 1,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(boqCreate).not.toHaveBeenCalled();
  });

  it('derives label/category/unit/rate from the material for a catalog pick', async () => {
    const create = jest.fn((args: Prisma.boq_linesCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const { service, auditRecord } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([]),
          create,
        },
      },
    });

    await service.addItem(
      'project_1',
      SCOPE,
      'estimate_1',
      { materialId: 'material_1', quantity: 10 },
      'user_1',
    );

    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.label).toBe(MATERIAL.name);
    expect(createArgs.data.unit_rate_inr).toBe(MATERIAL.rate_inr);
    expect(createArgs.data.estimate_id).toBe('estimate_1');
    expect(createArgs.data.status).toBe('DRAFT');
    expect(createArgs.data.taxable_amount_inr).toBe(10 * MATERIAL.rate_inr);
    expect(createArgs.data.calculation_version).toBe(1);
    expect(createArgs.data.hsn_sac_code).toBe(MATERIAL.hsn_sac_code);
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'estimate.add_item' }),
    );
  });

  it('creates a free-text custom item with a staff-supplied rate, never touching MaterialsService', async () => {
    const create = jest.fn((args: Prisma.boq_linesCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const { service, auditRecord, findOneMaterial } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([]),
          create,
        },
      },
    });

    await service.addItem('project_1', SCOPE, 'estimate_1', {
      customLabel: 'Site fencing',
      customCategory: 'sitework',
      customUnit: 'lot',
      customRateInr: 15000,
      customHsnSacCode: '9954',
      quantity: 1,
    });

    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.label).toBe('Site fencing');
    expect(createArgs.data.unit_rate_inr).toBe(15000);
    expect(createArgs.data.material_id).toBeUndefined();
    expect(createArgs.data.taxable_amount_inr).toBe(15000);
    expect(createArgs.data.hsn_sac_code).toBe('9954');
    expect(findOneMaterial).not.toHaveBeenCalled();
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'estimate.add_custom_item' }),
    );
  });

  it('applies wastage/margin/discount to a custom item exactly like a catalog pick', async () => {
    const create = jest.fn((args: Prisma.boq_linesCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([]),
          create,
        },
      },
    });

    await service.addItem('project_1', SCOPE, 'estimate_1', {
      customLabel: 'Site fencing',
      customCategory: 'sitework',
      customUnit: 'lot',
      customRateInr: 100,
      quantity: 10,
      marginPercent: 10,
    });

    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.taxable_amount_inr).toBe(1100); // 1000 + 10%
  });

  it('sort_order is scoped per estimate, not per project', async () => {
    const create = jest.fn((args: Prisma.boq_linesCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const findFirst = jest.fn().mockResolvedValue({ sort_order: 2 });
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        boq_lines: {
          findFirst,
          findMany: jest.fn().mockResolvedValue([]),
          create,
        },
      },
    });

    await service.addItem('project_1', SCOPE, 'estimate_1', {
      materialId: 'material_1',
      quantity: 1,
    });

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { estimate_id: 'estimate_1' } }),
    );
    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.sort_order).toBe(3);
  });
});

describe('EstimatesService.removeItem', () => {
  it('404s when the line does not belong to the estimate', async () => {
    const del = jest.fn();
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(null),
          delete: del,
        },
      },
    });

    await expect(
      service.removeItem('project_1', SCOPE, 'estimate_1', 'boq_line_other'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(del).not.toHaveBeenCalled();
  });

  it('409s when the estimate is no longer a draft', async () => {
    const del = jest.fn();
    const { service } = serviceWith({
      prisma: {
        estimates: {
          findFirst: jest.fn().mockResolvedValue(APPROVED_ESTIMATE),
        },
        boq_lines: { delete: del },
      },
    });

    await expect(
      service.removeItem('project_1', SCOPE, 'estimate_1', 'boq_line_1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(del).not.toHaveBeenCalled();
  });

  it('deletes an owned draft item and records the audit log', async () => {
    const existing = { id: 'boq_line_1', estimate_id: 'estimate_1' };
    const del = jest.fn().mockResolvedValue(existing);
    const { service, auditRecord } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(existing),
          findMany: jest.fn().mockResolvedValue([]),
          delete: del,
        },
      },
    });

    await service.removeItem(
      'project_1',
      SCOPE,
      'estimate_1',
      'boq_line_1',
      'user_1',
    );

    expect(del).toHaveBeenCalledWith({ where: { id: 'boq_line_1' } });
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'estimate.remove_item',
        beforeJson: existing,
      }),
    );
  });
});
