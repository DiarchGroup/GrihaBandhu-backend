import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { BoqCalculatorService } from './boq-calculator.service';
import { BoqTotalsService } from './boq-totals.service';
import { GstCalculatorService } from './gst-calculator.service';

function serviceWith(prisma: Partial<Record<string, unknown>>) {
  const computeGstTotals = jest
    .fn()
    .mockResolvedValue({ cgstInr: 0, sgstInr: 0, igstInr: 0, totalGstInr: 0 });
  const gstCalculator = {
    computeTotals: computeGstTotals,
  } as unknown as GstCalculatorService;
  const service = new BoqTotalsService(
    prisma as unknown as PrismaService,
    new BoqCalculatorService(),
    gstCalculator,
  );
  return { service, computeGstTotals };
}

const LINE = {
  quantity: 10,
  unit_rate_inr: 100,
  wastage_percent: 0,
  margin_percent: 0,
  discount_percent: 0,
  hsn_sac_code: '2523',
};

describe('BoqTotalsService intra-/inter-state resolution', () => {
  it('defaults to intra-state when the project has no site_state set', async () => {
    const { service, computeGstTotals } = serviceWith({
      projects: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ organization_id: 'org_1', site_state: null }),
      },
    });

    await service.computeTotals('project_1', [LINE] as never);

    expect(computeGstTotals).toHaveBeenCalledWith(expect.anything(), true);
  });

  it('defaults to intra-state when the organization has no state set', async () => {
    const { service, computeGstTotals } = serviceWith({
      projects: {
        findUnique: jest.fn().mockResolvedValue({
          organization_id: 'org_1',
          site_state: 'Maharashtra',
        }),
      },
      organizations: {
        findUnique: jest.fn().mockResolvedValue({ state: null }),
      },
    });

    await service.computeTotals('project_1', [LINE] as never);

    expect(computeGstTotals).toHaveBeenCalledWith(expect.anything(), true);
  });

  it('is intra-state when organization.state matches project.site_state (case/whitespace-insensitive)', async () => {
    const { service, computeGstTotals } = serviceWith({
      projects: {
        findUnique: jest.fn().mockResolvedValue({
          organization_id: 'org_1',
          site_state: '  Maharashtra ',
        }),
      },
      organizations: {
        findUnique: jest.fn().mockResolvedValue({ state: 'maharashtra' }),
      },
    });

    await service.computeTotals('project_1', [LINE] as never);

    expect(computeGstTotals).toHaveBeenCalledWith(expect.anything(), true);
  });

  it('is inter-state when organization.state differs from project.site_state', async () => {
    const { service, computeGstTotals } = serviceWith({
      projects: {
        findUnique: jest.fn().mockResolvedValue({
          organization_id: 'org_1',
          site_state: 'Karnataka',
        }),
      },
      organizations: {
        findUnique: jest.fn().mockResolvedValue({ state: 'Maharashtra' }),
      },
    });

    await service.computeTotals('project_1', [LINE] as never);

    expect(computeGstTotals).toHaveBeenCalledWith(expect.anything(), false);
  });
});

describe('BoqTotalsService aggregation', () => {
  it('sums taxable amounts into subtotal and passes each line to the GST calculator', async () => {
    const { service, computeGstTotals } = serviceWith({
      projects: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ organization_id: 'org_1', site_state: null }),
      },
    });
    computeGstTotals.mockResolvedValue({
      cgstInr: 90,
      sgstInr: 90,
      igstInr: 0,
      totalGstInr: 180,
    });

    const result = await service.computeTotals('project_1', [LINE] as never);

    expect(result.subtotal).toBe(1000);
    expect(result.gst).toBe(180);
    expect(result.grandTotal).toBe(1180);
    expect(computeGstTotals).toHaveBeenCalledWith(
      [{ hsnSacCode: '2523', taxableAmountInr: 1000 }],
      true,
    );
  });

  it('returns zero totals for an empty line set without erroring', async () => {
    const { service } = serviceWith({
      projects: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ organization_id: 'org_1', site_state: null }),
      },
    });

    const result = await service.computeTotals('project_1', []);

    expect(result).toEqual({
      subtotal: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      gst: 0,
      grandTotal: 0,
    });
  });
});
