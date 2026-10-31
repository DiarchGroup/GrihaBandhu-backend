import type { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { GstRatesService } from '../gst-rates/gst-rates.service';

// Applied whenever a line has no HSN/SAC code, or has one with no
// configured gst_rate yet — never a hard failure. This mirrors today's
// behavior exactly until real HSN/SAC data is filled in, so nothing that
// works today stops working while the catalog is incomplete.
export const FALLBACK_GST_RATE_PERCENT = 18;

export interface GstLineInput {
  hsnSacCode: string | null;
  taxableAmountInr: number;
}

export interface GstBreakdown {
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  totalGstInr: number;
}

// Product spec 4.3 row 4: CGST+SGST for intra-state, IGST for inter-state,
// resolved per line by HSN/SAC — never one hardcoded global rate.
@Injectable()
export class GstCalculatorService {
  constructor(private readonly gstRatesService: GstRatesService) {}

  async computeTotals(
    lines: GstLineInput[],
    isIntraState: boolean,
    client?: Pick<PrismaService, 'gst_rates'>,
  ): Promise<GstBreakdown> {
    let cgstInr = 0;
    let sgstInr = 0;
    let igstInr = 0;

    for (const line of lines) {
      const ratePercent = await this.resolveRatePercent(
        line.hsnSacCode,
        client,
      );
      const lineGstInr = Math.round(
        line.taxableAmountInr * (ratePercent / 100),
      );

      if (isIntraState) {
        // Split evenly with any odd rupee going to CGST, so cgst + sgst
        // always equals the line's total GST exactly (no rounding drift).
        const half = Math.round(lineGstInr / 2);
        cgstInr += half;
        sgstInr += lineGstInr - half;
      } else {
        igstInr += lineGstInr;
      }
    }

    return {
      cgstInr,
      sgstInr,
      igstInr,
      totalGstInr: cgstInr + sgstInr + igstInr,
    };
  }

  private async resolveRatePercent(
    hsnSacCode: string | null,
    client?: Pick<PrismaService, 'gst_rates'>,
  ): Promise<number> {
    if (!hsnSacCode) {
      return FALLBACK_GST_RATE_PERCENT;
    }
    const applicable = client
      ? await this.gstRatesService.findApplicable(hsnSacCode, client)
      : await this.gstRatesService.findApplicable(hsnSacCode);
    return applicable?.rate_percent ?? FALLBACK_GST_RATE_PERCENT;
  }
}
