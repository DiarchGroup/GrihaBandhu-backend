import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { GstRatesService } from '../gst-rates/gst-rates.service';
import { MaterialsService } from '../materials/materials.service';
import { BoqCalculatorService } from './boq-calculator.service';
import { BoqTotalsService } from './boq-totals.service';
import { BoqService } from './boq.service';
import { GstCalculatorService } from './gst-calculator.service';

const SCOPE = { type: 'ALL' as const };
const PROJECT = { id: 'project_1', organization_id: 'org_1' };
const MATERIAL = {
  id: 'material_1',
  name: 'OPC 53 Grade Cement',
  category: 'cement',
  unit: 'bag',
  rate_inr: 420,
  hsn_sac_code: '2523',
};
// Zero-everything stub: BoqTotalsService's own logic (state resolution, GST
// splitting, aggregation) is tested in boq-totals.service.spec.ts and
// gst-calculator.service.spec.ts — BoqService's tests only need to know
// buildBoqResponse() spreads whatever this returns into the response.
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

  const service = new BoqService(
    prisma,
    projectAccessResolver,
    audit,
    materialsService,
    new BoqCalculatorService(),
    boqTotals,
  );
  return {
    service,
    auditRecord,
    getAccessibleProject,
    findOneMaterial,
  };
}

describe('BoqService addLine/removeLine', () => {
  it('addLine derives label/category/unit/rate/hsn_sac_code from the material, not the DTO', async () => {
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
    expect(createArgs.data.hsn_sac_code).toBe(MATERIAL.hsn_sac_code);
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

  it('addLine computes taxable_amount_inr with default (0) wastage/margin/discount', async () => {
    const create = jest.fn((args: Prisma.boq_linesCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const { service } = serviceWith({
      prisma: {
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([]),
          create,
        },
      },
    });

    await service.addLine('project_1', SCOPE, {
      materialId: 'material_1',
      quantity: 10,
    });

    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.wastage_percent).toBe(0);
    expect(createArgs.data.taxable_amount_inr).toBe(10 * MATERIAL.rate_inr);
    expect(createArgs.data.calculation_version).toBe(1);
    expect(createArgs.data.rate_snapshot_json).toBeDefined();
  });

  it('addLine applies wastage/margin/discount from the DTO to taxable_amount_inr', async () => {
    const create = jest.fn((args: Prisma.boq_linesCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const { service } = serviceWith({
      prisma: {
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([]),
          create,
        },
      },
      findOneMaterial: jest
        .fn()
        .mockResolvedValue({ ...MATERIAL, rate_inr: 100 }),
    });

    await service.addLine('project_1', SCOPE, {
      materialId: 'material_1',
      quantity: 10,
      wastagePercent: 10,
      marginPercent: 10,
      discountPercent: 10,
    });

    const [[createArgs]] = create.mock.calls;
    // base = 10*1.1*100 = 1100; +10% margin = 1210; -10% discount of 1210 = 121 -> 1089
    expect(createArgs.data.taxable_amount_inr).toBe(1089);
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

  it('getBoqForProject spreads whatever BoqTotalsService.computeTotals returns', async () => {
    const totals = {
      subtotal: 1000,
      cgst: 90,
      sgst: 90,
      igst: 0,
      gst: 180,
      grandTotal: 1180,
    };
    const boqTotals = {
      computeTotals: jest.fn().mockResolvedValue(totals),
    } as unknown as BoqTotalsService;
    const { service } = serviceWith({
      prisma: { boq_lines: { findMany: jest.fn().mockResolvedValue([]) } },
      boqTotals,
    });

    const result = await service.getBoqForProject('project_1', SCOPE);

    expect(result).toMatchObject(totals);
  });

  it('end to end: real BoqTotalsService+GstCalculatorService resolve intra-state CGST/SGST from the project/organization state', async () => {
    const lines = [
      {
        quantity: 10,
        unit_rate_inr: 100,
        wastage_percent: 0,
        margin_percent: 0,
        discount_percent: 0,
        hsn_sac_code: null,
      },
    ];
    const gstRatesService = {
      findApplicable: jest.fn().mockResolvedValue(null),
    } as unknown as GstRatesService;
    const boqTotals = new BoqTotalsService(
      {
        projects: {
          findUnique: jest.fn().mockResolvedValue({
            organization_id: 'org_1',
            site_state: 'Maharashtra',
          }),
        },
        organizations: {
          findUnique: jest.fn().mockResolvedValue({ state: 'Maharashtra' }),
        },
      } as unknown as PrismaService,
      new BoqCalculatorService(),
      new GstCalculatorService(gstRatesService),
    );
    const { service } = serviceWith({
      prisma: { boq_lines: { findMany: jest.fn().mockResolvedValue(lines) } },
      boqTotals,
    });

    const result = await service.getBoqForProject('project_1', SCOPE);

    expect(result.subtotal).toBe(1000);
    expect(result.cgst).toBe(90);
    expect(result.sgst).toBe(90);
    expect(result.igst).toBe(0);
    expect(result.gst).toBe(180);
    expect(result.grandTotal).toBe(1180);
  });
});

describe('BoqService.updateLineQuantity', () => {
  it('404s when the line does not belong to the project', async () => {
    const update = jest.fn();
    const { service } = serviceWith({
      prisma: {
        boq_lines: { findFirst: jest.fn().mockResolvedValue(null), update },
      },
    });

    await expect(
      service.updateLineQuantity('project_1', SCOPE, 'boq_line_missing', {
        quantity: 5,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(update).not.toHaveBeenCalled();
  });

  it('recomputes taxable_amount_inr from the new quantity, keeping the existing wastage/margin/discount when unspecified', async () => {
    const existing = {
      id: 'boq_line_1',
      project_id: 'project_1',
      unit_rate_inr: 100,
      wastage_percent: 10,
      margin_percent: 0,
      discount_percent: 0,
    };
    const update = jest.fn().mockResolvedValue(existing);
    const { service } = serviceWith({
      prisma: {
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(existing),
          findMany: jest.fn().mockResolvedValue([]),
          update,
        },
      },
    });

    await service.updateLineQuantity('project_1', SCOPE, 'boq_line_1', {
      quantity: 20,
    });

    const [[updateArgs]] = update.mock.calls as [Prisma.boq_linesUpdateArgs[]];
    expect(updateArgs.data.wastage_percent).toBe(10);
    expect(updateArgs.data.taxable_amount_inr).toBe(20 * 1.1 * 100);
  });

  it('overrides wastage/margin/discount when the DTO provides them', async () => {
    const existing = {
      id: 'boq_line_1',
      project_id: 'project_1',
      unit_rate_inr: 100,
      wastage_percent: 10,
      margin_percent: 0,
      discount_percent: 0,
    };
    const update = jest.fn().mockResolvedValue(existing);
    const { service } = serviceWith({
      prisma: {
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(existing),
          findMany: jest.fn().mockResolvedValue([]),
          update,
        },
      },
    });

    await service.updateLineQuantity('project_1', SCOPE, 'boq_line_1', {
      quantity: 10,
      wastagePercent: 0,
      marginPercent: 20,
    });

    const [[updateArgs]] = update.mock.calls as [Prisma.boq_linesUpdateArgs[]];
    expect(updateArgs.data.wastage_percent).toBe(0);
    expect(updateArgs.data.margin_percent).toBe(20);
    expect(updateArgs.data.taxable_amount_inr).toBe(1200); // 10*100=1000 +20% = 1200
  });

  it('propagates the access-check failure before touching boq_lines', async () => {
    const findFirst = jest.fn();
    const { service } = serviceWith({
      getAccessibleProject: jest
        .fn()
        .mockRejectedValue(new NotFoundException('nope')),
      prisma: { boq_lines: { findFirst } },
    });

    await expect(
      service.updateLineQuantity('project_1', SCOPE, 'boq_line_1', {
        quantity: 1,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).not.toHaveBeenCalled();
  });
});

describe('BoqService freeze guard (Phase 6)', () => {
  it('updateLineQuantity 409s when the line belongs to an APPROVED estimate', async () => {
    const existing = {
      id: 'boq_line_1',
      project_id: 'project_1',
      estimate_id: 'estimate_1',
      unit_rate_inr: 100,
      wastage_percent: 0,
      margin_percent: 0,
      discount_percent: 0,
    };
    const update = jest.fn();
    const { service } = serviceWith({
      prisma: {
        boq_lines: { findFirst: jest.fn().mockResolvedValue(existing), update },
        estimates: {
          findUnique: jest.fn().mockResolvedValue({ status: 'APPROVED' }),
        },
      },
    });

    await expect(
      service.updateLineQuantity('project_1', SCOPE, 'boq_line_1', {
        quantity: 5,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });

  it('removeLine 409s when the line belongs to an APPROVED estimate', async () => {
    const existing = {
      id: 'boq_line_1',
      project_id: 'project_1',
      estimate_id: 'estimate_1',
    };
    const del = jest.fn();
    const { service } = serviceWith({
      prisma: {
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(existing),
          delete: del,
        },
        estimates: {
          findUnique: jest.fn().mockResolvedValue({ status: 'APPROVED' }),
        },
      },
    });

    await expect(
      service.removeLine('project_1', SCOPE, 'boq_line_1'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(del).not.toHaveBeenCalled();
  });

  it('does not check estimates at all for a line with no estimate_id (the direct staff add-line path)', async () => {
    const existing = {
      id: 'boq_line_1',
      project_id: 'project_1',
      estimate_id: null,
      unit_rate_inr: 100,
      wastage_percent: 0,
      margin_percent: 0,
      discount_percent: 0,
    };
    const findUniqueEstimate = jest.fn();
    const update = jest.fn().mockResolvedValue(existing);
    const { service } = serviceWith({
      prisma: {
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(existing),
          findMany: jest.fn().mockResolvedValue([]),
          update,
        },
        estimates: { findUnique: findUniqueEstimate },
      },
    });

    await service.updateLineQuantity('project_1', SCOPE, 'boq_line_1', {
      quantity: 5,
    });

    expect(findUniqueEstimate).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalled();
  });

  it('allows editing a line that belongs to a DRAFT (not yet approved) estimate', async () => {
    const existing = {
      id: 'boq_line_1',
      project_id: 'project_1',
      estimate_id: 'estimate_1',
      unit_rate_inr: 100,
      wastage_percent: 0,
      margin_percent: 0,
      discount_percent: 0,
    };
    const update = jest.fn().mockResolvedValue(existing);
    const { service } = serviceWith({
      prisma: {
        boq_lines: {
          findFirst: jest.fn().mockResolvedValue(existing),
          findMany: jest.fn().mockResolvedValue([]),
          update,
        },
        estimates: {
          findUnique: jest.fn().mockResolvedValue({ status: 'DRAFT' }),
        },
      },
    });

    await service.updateLineQuantity('project_1', SCOPE, 'boq_line_1', {
      quantity: 5,
    });

    expect(update).toHaveBeenCalled();
  });
});
