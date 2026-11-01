import { Injectable } from '@nestjs/common';
import { boq_lines } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { BoqCalculatorService } from './boq-calculator.service';
import { GstCalculatorService } from './gst-calculator.service';

export interface BoqTotals {
  subtotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
  grandTotal: number;
}

// The single place BoqService and EstimatesService both go to turn a set of
// boq_lines rows into totals — itemized cost (Phase 3) and GST automation
// (Phase 4) combined. Always recomputed fresh from each line's current
// columns, never read from a stored snapshot — see the schema comments on
// boq_lines.
@Injectable()
export class BoqTotalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly boqCalculator: BoqCalculatorService,
    private readonly gstCalculator: GstCalculatorService,
  ) {}

  async computeTotals(
    projectId: string,
    lines: boq_lines[],
    client?: Pick<PrismaService, 'projects' | 'organizations' | 'gst_rates'>,
  ): Promise<BoqTotals> {
    const isIntraState = await this.resolveIsIntraState(
      projectId,
      client ?? this.prisma,
    );

    const lineCosts = lines.map((line) => ({
      hsnSacCode: line.hsn_sac_code,
      ...this.boqCalculator.computeLine({
        quantity: line.quantity,
        unitRateInr: line.unit_rate_inr,
        wastagePercent: line.wastage_percent,
        marginPercent: line.margin_percent,
        discountPercent: line.discount_percent,
      }),
    }));

    const subtotal = lineCosts.reduce(
      (sum, line) => sum + line.taxableAmountInr,
      0,
    );
    const inputs = lineCosts.map((line) => ({
      hsnSacCode: line.hsnSacCode,
      taxableAmountInr: line.taxableAmountInr,
    }));
    const { cgstInr, sgstInr, igstInr, totalGstInr } = client
      ? await this.gstCalculator.computeTotals(inputs, isIntraState, client)
      : await this.gstCalculator.computeTotals(inputs, isIntraState);

    return {
      subtotal,
      cgst: cgstInr,
      sgst: sgstInr,
      igst: igstInr,
      gst: totalGstInr,
      grandTotal: subtotal + totalGstInr,
    };
  }

  // Missing state data on either side (organization.state or
  // projects.site_state not yet configured) defaults to intra-state — no
  // less accurate than guessing inter-state when there isn't enough data to
  // tell them apart, and it's the more common case day one.
  private async resolveIsIntraState(
    projectId: string,
    client: Pick<PrismaService, 'projects' | 'organizations'>,
  ): Promise<boolean> {
    const project = await client.projects.findUnique({
      where: { id: projectId },
      select: { organization_id: true, site_state: true },
    });
    if (!project?.site_state) {
      return true;
    }
    const organization = await client.organizations.findUnique({
      where: { id: project.organization_id },
      select: { state: true },
    });
    if (!organization?.state) {
      return true;
    }
    return (
      organization.state.trim().toLowerCase() ===
      project.site_state.trim().toLowerCase()
    );
  }
}
