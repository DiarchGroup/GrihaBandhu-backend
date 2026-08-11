import { GstRatesService } from '../gst-rates/gst-rates.service';
import { GstCalculatorService } from './gst-calculator.service';

function serviceWith(findApplicable: jest.Mock) {
  const gstRatesService = {
    findApplicable,
  } as unknown as GstRatesService;
  return new GstCalculatorService(gstRatesService);
}

describe('GstCalculatorService', () => {
  it('falls back to 18% when a line has no HSN/SAC code, without querying gst_rates', async () => {
    const findApplicable = jest.fn();
    const calculator = serviceWith(findApplicable);

    const result = await calculator.computeTotals(
      [{ hsnSacCode: null, taxableAmountInr: 1000 }],
      true,
    );

    expect(findApplicable).not.toHaveBeenCalled();
    expect(result.totalGstInr).toBe(180);
  });

  it('falls back to 18% when HSN/SAC is set but no gst_rate has been configured', async () => {
    const findApplicable = jest.fn().mockResolvedValue(null);
    const calculator = serviceWith(findApplicable);

    const result = await calculator.computeTotals(
      [{ hsnSacCode: '2523', taxableAmountInr: 1000 }],
      true,
    );

    expect(findApplicable).toHaveBeenCalledWith('2523');
    expect(result.totalGstInr).toBe(180);
  });

  it('uses the configured rate when one exists for the HSN/SAC code', async () => {
    const findApplicable = jest.fn().mockResolvedValue({ rate_percent: 28 });
    const calculator = serviceWith(findApplicable);

    const result = await calculator.computeTotals(
      [{ hsnSacCode: '2523', taxableAmountInr: 1000 }],
      true,
    );

    expect(result.totalGstInr).toBe(280);
  });

  it('splits evenly into CGST+SGST for intra-state, with IGST at 0', async () => {
    const calculator = serviceWith(jest.fn().mockResolvedValue(null));

    const result = await calculator.computeTotals(
      [{ hsnSacCode: null, taxableAmountInr: 1000 }],
      true,
    );

    expect(result.cgstInr).toBe(90);
    expect(result.sgstInr).toBe(90);
    expect(result.igstInr).toBe(0);
    expect(result.cgstInr + result.sgstInr).toBe(result.totalGstInr);
  });

  it('puts the full amount in IGST for inter-state, with CGST/SGST at 0', async () => {
    const calculator = serviceWith(jest.fn().mockResolvedValue(null));

    const result = await calculator.computeTotals(
      [{ hsnSacCode: null, taxableAmountInr: 1000 }],
      false,
    );

    expect(result.cgstInr).toBe(0);
    expect(result.sgstInr).toBe(0);
    expect(result.igstInr).toBe(180);
  });

  it('an odd line-GST rupee goes to CGST so cgst + sgst never drifts from the total', async () => {
    const calculator = serviceWith(jest.fn().mockResolvedValue(null));

    // 1000 * 18% = 180 (even) -> use a rate that yields an odd total instead.
    const result = await calculator.computeTotals(
      [{ hsnSacCode: '2523', taxableAmountInr: 1000 }],
      true,
    );
    const oddRateResult = await serviceWith(
      jest.fn().mockResolvedValue({ rate_percent: 17 }),
    ).computeTotals([{ hsnSacCode: '2523', taxableAmountInr: 1000 }], true);

    expect(result.cgstInr + result.sgstInr).toBe(result.totalGstInr);
    expect(oddRateResult.totalGstInr).toBe(170);
    expect(oddRateResult.cgstInr + oddRateResult.sgstInr).toBe(170);
    expect(oddRateResult.cgstInr).toBe(85);
    expect(oddRateResult.sgstInr).toBe(85);
  });

  it('sums GST across multiple lines with different rates', async () => {
    const findApplicable = jest.fn((code: string) =>
      Promise.resolve(code === '2523' ? { rate_percent: 28 } : null),
    );
    const calculator = serviceWith(findApplicable);

    const result = await calculator.computeTotals(
      [
        { hsnSacCode: '2523', taxableAmountInr: 1000 }, // 28% -> 280
        { hsnSacCode: null, taxableAmountInr: 1000 }, // fallback 18% -> 180
      ],
      false,
    );

    expect(result.igstInr).toBe(460);
  });
});
