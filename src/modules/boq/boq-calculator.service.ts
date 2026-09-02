import { Injectable } from '@nestjs/common';

// Bumped whenever the formula below changes. Stored on each line as
// calculation_version so a later phase can tell which formula produced a
// given taxable_amount_inr/rate_snapshot_json without recomputing it.
export const CALCULATION_VERSION = 1;

export interface LineCostInputs {
  quantity: number;
  unitRateInr: number;
  wastagePercent: number;
  marginPercent: number;
  discountPercent: number;
}

export interface LineCostResult {
  taxableAmountInr: number;
  effectiveQuantity: number;
  calculationVersion: number;
  rateSnapshot: Record<string, unknown>;
}

// Deterministic, server-side cost calculation (product spec 4.3 row 3):
// wastage inflates the quantity actually needed, margin adds markup on top
// of that base cost, and discount reduces the result — in that order, each
// applied to the running total, not all three applied independently to the
// original base amount.
@Injectable()
export class BoqCalculatorService {
  computeLine(inputs: LineCostInputs): LineCostResult {
    const effectiveQuantity =
      inputs.quantity * (1 + inputs.wastagePercent / 100);
    const baseAmount = effectiveQuantity * inputs.unitRateInr;
    const marginAmount = baseAmount * (inputs.marginPercent / 100);
    const discountAmount =
      (baseAmount + marginAmount) * (inputs.discountPercent / 100);
    const taxableAmountInr = Math.round(
      baseAmount + marginAmount - discountAmount,
    );

    return {
      taxableAmountInr,
      effectiveQuantity,
      calculationVersion: CALCULATION_VERSION,
      rateSnapshot: {
        calculationVersion: CALCULATION_VERSION,
        quantity: inputs.quantity,
        unitRateInr: inputs.unitRateInr,
        wastagePercent: inputs.wastagePercent,
        marginPercent: inputs.marginPercent,
        discountPercent: inputs.discountPercent,
        effectiveQuantity,
        baseAmount,
        marginAmount,
        discountAmount,
        taxableAmountInr,
      },
    };
  }

  // Always recomputed fresh from each line's current columns rather than
  // read from the stored taxable_amount_inr snapshot — see the schema
  // comment on boq_lines. Keeps GET /boq correct even for rows written
  // before this phase existed (they default to 0/0/0 wastage/margin/discount,
  // which reduces to the original quantity * unit_rate_inr).
  subtotalFor(lines: LineCostInputs[]): number {
    return lines.reduce(
      (sum, line) => sum + this.computeLine(line).taxableAmountInr,
      0,
    );
  }
}
