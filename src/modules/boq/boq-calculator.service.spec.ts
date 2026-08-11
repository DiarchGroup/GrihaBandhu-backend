import {
  BoqCalculatorService,
  CALCULATION_VERSION,
} from './boq-calculator.service';

describe('BoqCalculatorService', () => {
  const calculator = new BoqCalculatorService();

  it('reduces to quantity * unitRateInr when wastage/margin/discount are all 0', () => {
    const result = calculator.computeLine({
      quantity: 10,
      unitRateInr: 420,
      wastagePercent: 0,
      marginPercent: 0,
      discountPercent: 0,
    });

    expect(result.taxableAmountInr).toBe(4200);
    expect(result.calculationVersion).toBe(CALCULATION_VERSION);
  });

  it('wastage inflates the effective quantity before pricing', () => {
    // 10 * 1.10 = 11 effective units * 100 = 1100
    const result = calculator.computeLine({
      quantity: 10,
      unitRateInr: 100,
      wastagePercent: 10,
      marginPercent: 0,
      discountPercent: 0,
    });

    expect(result.taxableAmountInr).toBe(1100);
  });

  it('margin is applied on top of the (wastage-adjusted) base amount', () => {
    // base = 10 * 100 = 1000; margin 10% = 100 -> 1100
    const result = calculator.computeLine({
      quantity: 10,
      unitRateInr: 100,
      wastagePercent: 0,
      marginPercent: 10,
      discountPercent: 0,
    });

    expect(result.taxableAmountInr).toBe(1100);
  });

  it('discount is applied on the base + margin, not the original base alone', () => {
    // base = 1000, margin 10% = 100 -> 1100, discount 10% of 1100 = 110 -> 990
    const result = calculator.computeLine({
      quantity: 10,
      unitRateInr: 100,
      wastagePercent: 0,
      marginPercent: 10,
      discountPercent: 10,
    });

    expect(result.taxableAmountInr).toBe(990);
  });

  it('rounds the final taxable amount to the nearest rupee', () => {
    const result = calculator.computeLine({
      quantity: 3,
      unitRateInr: 33,
      wastagePercent: 0,
      marginPercent: 0,
      discountPercent: 0,
    });

    expect(result.taxableAmountInr).toBe(99);
    expect(Number.isInteger(result.taxableAmountInr)).toBe(true);
  });

  it('rateSnapshot captures every input and intermediate value', () => {
    const result = calculator.computeLine({
      quantity: 10,
      unitRateInr: 100,
      wastagePercent: 10,
      marginPercent: 10,
      discountPercent: 10,
    });

    expect(result.rateSnapshot).toMatchObject({
      calculationVersion: CALCULATION_VERSION,
      quantity: 10,
      unitRateInr: 100,
      wastagePercent: 10,
      marginPercent: 10,
      discountPercent: 10,
    });
  });

  it('subtotalFor sums taxableAmountInr across lines', () => {
    const subtotal = calculator.subtotalFor([
      {
        quantity: 10,
        unitRateInr: 100,
        wastagePercent: 0,
        marginPercent: 0,
        discountPercent: 0,
      },
      {
        quantity: 5,
        unitRateInr: 200,
        wastagePercent: 0,
        marginPercent: 0,
        discountPercent: 0,
      },
    ]);

    expect(subtotal).toBe(1000 + 1000);
  });
});
