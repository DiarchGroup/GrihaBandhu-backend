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
import { PaymentsService } from '../payments/payments.service';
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
  boqTotals?: BoqTotalsService;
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
  const boqTotals =
    overrides.boqTotals ??
    ({
      computeTotals: jest.fn().mockResolvedValue(ZERO_TOTALS),
    } as unknown as BoqTotalsService);

  const createMilestone = jest.fn();
  const paymentsService = {
    createMilestone,
  } as unknown as PaymentsService;

  const service = new EstimatesService(
    prisma,
    projectAccessResolver,
    audit,
    materialsService,
    new BoqCalculatorService(),
    boqTotals,
    paymentsService,
  );
  return {
    service,
    auditRecord,
    getAccessibleProject,
    findOneMaterial,
    createMilestone,
  };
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

describe('EstimatesService.createVersion', () => {
  it('snapshots the current items and totals, starting at snapshot_version 1', async () => {
    const items = [{ id: 'boq_line_1', label: 'Cement' }];
    const totals = {
      subtotal: 1000,
      cgst: 90,
      sgst: 90,
      igst: 0,
      gst: 180,
      grandTotal: 1180,
    };
    const create = jest.fn((args: Prisma.estimate_versionsCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const { service, auditRecord } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        boq_lines: { findMany: jest.fn().mockResolvedValue(items) },
        estimate_versions: {
          findFirst: jest.fn().mockResolvedValue(null),
          create,
        },
      },
      boqTotals: {
        computeTotals: jest.fn().mockResolvedValue(totals),
      } as unknown as BoqTotalsService,
    });

    await service.createVersion('project_1', SCOPE, 'estimate_1', 'user_1');

    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.snapshot_version).toBe(1);
    expect(createArgs.data.subtotal_inr).toBe(1000);
    expect(createArgs.data.gst_inr).toBe(180);
    expect(createArgs.data.grand_total_inr).toBe(1180);
    expect(createArgs.data.items_snapshot_json).toEqual(items);
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'estimate.version.create' }),
    );
  });

  it('increments snapshot_version from the previous max for that estimate', async () => {
    const create = jest.fn((args: Prisma.estimate_versionsCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        boq_lines: { findMany: jest.fn().mockResolvedValue([]) },
        estimate_versions: {
          findFirst: jest.fn().mockResolvedValue({ snapshot_version: 2 }),
          create,
        },
      },
    });

    await service.createVersion('project_1', SCOPE, 'estimate_1');

    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.snapshot_version).toBe(3);
  });

  it('404s when the estimate does not belong to the project', async () => {
    const create = jest.fn();
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(null) },
        estimate_versions: { create },
      },
    });

    await expect(
      service.createVersion('project_1', SCOPE, 'estimate_missing'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('EstimatesService.listVersions', () => {
  it('lists versions for the estimate, newest first', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        estimate_versions: { findMany },
      },
    });

    await service.listVersions('project_1', SCOPE, 'estimate_1');

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { estimate_id: 'estimate_1' },
        orderBy: { snapshot_version: 'desc' },
      }),
    );
  });
});

describe('EstimatesService.compareVersions', () => {
  it('404s when either version does not exist for the estimate', async () => {
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        estimate_versions: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      },
    });

    await expect(
      service.compareVersions('project_1', SCOPE, 'estimate_1', 1, 2),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns both versions plus the item diff between their snapshots', async () => {
    const versionA = {
      snapshot_version: 1,
      items_snapshot_json: [{ id: 'boq_line_1', quantity: 10 }],
    };
    const versionB = {
      snapshot_version: 2,
      items_snapshot_json: [{ id: 'boq_line_1', quantity: 20 }],
    };
    const findFirst = jest.fn((args: Prisma.estimate_versionsFindFirstArgs) =>
      Promise.resolve(args.where?.snapshot_version === 1 ? versionA : versionB),
    );
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        estimate_versions: { findFirst },
      },
    });

    const result = await service.compareVersions(
      'project_1',
      SCOPE,
      'estimate_1',
      1,
      2,
    );

    expect(result.versionA).toBe(versionA);
    expect(result.versionB).toBe(versionB);
    expect(result.itemsChanged).toHaveLength(1);
    expect(result.itemsChanged[0].changedFields).toContain('quantity');
  });
});

describe('EstimatesService.approve', () => {
  function draftPrismaFor() {
    return {
      estimates: {
        findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE),
        update: jest.fn().mockResolvedValue(DRAFT_ESTIMATE),
      },
      boq_lines: {
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      estimate_versions: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn((args: Prisma.estimate_versionsCreateArgs) =>
          Promise.resolve({ ...args.data }),
        ),
      },
      estimate_change_requests: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    };
  }

  it('409s when the estimate has an open change request', async () => {
    const prisma = draftPrismaFor();
    prisma.estimate_change_requests.findFirst = jest
      .fn()
      .mockResolvedValue({ id: 'cr_1', status: 'OPEN' });
    const { service } = serviceWith({ prisma });

    await expect(
      service.approve('project_1', SCOPE, 'estimate_1', {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('409s when the estimate is already approved', async () => {
    const prisma = draftPrismaFor();
    prisma.estimates.findFirst = jest.fn().mockResolvedValue(APPROVED_ESTIMATE);
    const { service } = serviceWith({ prisma });

    await expect(
      service.approve('project_1', SCOPE, 'estimate_1', {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('freezes the estimate and its lines, and never touches payments by default', async () => {
    const prisma = draftPrismaFor();
    const { service, auditRecord, createMilestone } = serviceWith({ prisma });

    await service.approve('project_1', SCOPE, 'estimate_1', {}, 'user_1');

    const [[estimateUpdateArgs]] = prisma.estimates.update.mock.calls as [
      [Prisma.estimatesUpdateArgs],
    ];
    expect(estimateUpdateArgs.where).toEqual({ id: 'estimate_1' });
    expect(estimateUpdateArgs.data.status).toBe('APPROVED');

    const [[lineUpdateArgs]] = prisma.boq_lines.updateMany.mock.calls as [
      [Prisma.boq_linesUpdateManyArgs],
    ];
    expect(lineUpdateArgs.where).toEqual({ estimate_id: 'estimate_1' });
    expect(lineUpdateArgs.data).toEqual({ status: 'APPROVED' });

    expect(createMilestone).not.toHaveBeenCalled();
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'estimate.approve' }),
    );
  });

  it('creates a payment milestone for the grand total when asked', async () => {
    const totals = {
      subtotal: 1000,
      cgst: 90,
      sgst: 90,
      igst: 0,
      gst: 180,
      grandTotal: 1180,
    };
    const prisma = draftPrismaFor();
    const { service, createMilestone } = serviceWith({
      prisma,
      boqTotals: {
        computeTotals: jest.fn().mockResolvedValue(totals),
      } as unknown as BoqTotalsService,
    });

    await service.approve(
      'project_1',
      SCOPE,
      'estimate_1',
      { createPaymentMilestones: true },
      'user_1',
    );

    expect(createMilestone).toHaveBeenCalledWith(
      'project_1',
      SCOPE,
      expect.objectContaining({ amountInr: 1180 }),
      'user_1',
    );
  });
});

describe('EstimatesService.requestChanges', () => {
  it('creates an OPEN change request for a draft estimate', async () => {
    const create = jest.fn((args: Prisma.estimate_change_requestsCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const { service, auditRecord } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        estimate_change_requests: {
          findFirst: jest.fn().mockResolvedValue(null),
          create,
        },
      },
    });

    await service.requestChanges(
      'project_1',
      SCOPE,
      'estimate_1',
      { reason: 'Swap the flooring' },
      'user_1',
    );

    // status is deliberately not set here — the schema's @default("OPEN")
    // is the source of truth, same convention as createDraft()'s status.
    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.status).toBeUndefined();
    expect(createArgs.data.reason).toBe('Swap the flooring');
    expect(createArgs.data.estimate_id).toBe('estimate_1');
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'estimate.change_request.create' }),
    );
  });

  it('409s when an OPEN change request already exists', async () => {
    const create = jest.fn();
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        estimate_change_requests: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ id: 'cr_1', status: 'OPEN' }),
          create,
        },
      },
    });

    await expect(
      service.requestChanges('project_1', SCOPE, 'estimate_1', {
        reason: 'x',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
  });

  it('409s when the estimate is not a draft', async () => {
    const { service } = serviceWith({
      prisma: {
        estimates: {
          findFirst: jest.fn().mockResolvedValue(APPROVED_ESTIMATE),
        },
      },
    });

    await expect(
      service.requestChanges('project_1', SCOPE, 'estimate_1', {
        reason: 'x',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('EstimatesService.listChangeRequests', () => {
  it('lists change requests newest first', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        estimate_change_requests: { findMany },
      },
    });

    await service.listChangeRequests('project_1', SCOPE, 'estimate_1');

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { estimate_id: 'estimate_1' },
        orderBy: { created_at: 'desc' },
      }),
    );
  });
});

describe('EstimatesService.resolveChangeRequest', () => {
  it('404s when the change request does not exist for the estimate', async () => {
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        estimate_change_requests: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      },
    });

    await expect(
      service.resolveChangeRequest(
        'project_1',
        SCOPE,
        'estimate_1',
        'cr_missing',
        {},
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('409s when the change request is already resolved', async () => {
    const { service } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        estimate_change_requests: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ id: 'cr_1', status: 'RESOLVED' }),
        },
      },
    });

    await expect(
      service.resolveChangeRequest(
        'project_1',
        SCOPE,
        'estimate_1',
        'cr_1',
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('resolves an open change request and records the audit log', async () => {
    const openRequest = { id: 'cr_1', status: 'OPEN' };
    const update = jest.fn((args: Prisma.estimate_change_requestsUpdateArgs) =>
      Promise.resolve({ ...openRequest, ...args.data }),
    );
    const { service, auditRecord } = serviceWith({
      prisma: {
        estimates: { findFirst: jest.fn().mockResolvedValue(DRAFT_ESTIMATE) },
        estimate_change_requests: {
          findFirst: jest.fn().mockResolvedValue(openRequest),
          update,
        },
      },
    });

    await service.resolveChangeRequest(
      'project_1',
      SCOPE,
      'estimate_1',
      'cr_1',
      { resolutionNote: 'Fixed' },
      'user_1',
    );

    const [[updateArgs]] = update.mock.calls;
    expect(updateArgs.data.status).toBe('RESOLVED');
    expect(updateArgs.data.resolution_note).toBe('Fixed');
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'estimate.change_request.resolve' }),
    );
  });
});
