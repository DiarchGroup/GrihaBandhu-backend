import { buildFeasibility, toFeasibilityRoom } from './planner-feasibility';
import type { PersistablePlan } from './planner-plan.mapper';

function plan(
  rooms: PersistablePlan['rooms'],
  floors = [...new Set(rooms.map((r) => r.floor))],
): PersistablePlan {
  return {
    summary: '',
    rooms,
    extraInfo: '',
    estimatedCost: '',
    vastuScore: '',
    nextStep: '',
    floors,
  };
}

describe('toFeasibilityRoom', () => {
  it('reads sizeRooms output', () => {
    expect(toFeasibilityRoom('Master bedroom', '14x16 ft')).toEqual({
      name: 'Master bedroom',
      widthFt: 14,
      depthFt: 16,
      areaSqft: 224,
      openAir: false,
    });
  });

  it('reads an area-only size as a square', () => {
    const room = toFeasibilityRoom('Study', '100 sq ft');
    expect(room).toMatchObject({ widthFt: 10, depthFt: 10, areaSqft: 100 });
  });

  it('leaves unknown sizes unsized and marks open-air spaces', () => {
    expect(toFeasibilityRoom('Living', 'spacious').areaSqft).toBeNull();
    expect(toFeasibilityRoom('Terrace garden', 'open').openAir).toBe(true);
    expect(toFeasibilityRoom('Open kitchen', '10x12 ft').openAir).toBe(false);
  });
});

describe('buildFeasibility', () => {
  const twoStorey = plan([
    { name: 'Living room', size: '16x18 ft', floor: 'Ground floor' },
    { name: 'Kitchen', size: '10x12 ft', floor: 'Ground floor' },
    { name: 'Bathroom', size: '6x8 ft', floor: 'Ground floor' },
    { name: 'Master bedroom', size: '14x16 ft', floor: 'First floor' },
    { name: 'Bathroom 2', size: '6x8 ft', floor: 'First floor' },
    { name: 'Balcony', size: 'open', floor: 'First floor' },
  ]);

  it('computes areas, coverage and FAR for a plan that fits', () => {
    const report = buildFeasibility(twoStorey, { plotSize: '30x40' });

    expect(report.plot).toEqual({
      widthFt: 30,
      depthFt: 40,
      areaSqft: 1200,
      assumed: false,
    });
    // 288 + 120 + 48 = 456 carpet → 570 built-up.
    expect(report.floors[0]).toMatchObject({
      floor: 'Ground floor',
      carpetAreaSqft: 456,
      builtUpAreaSqft: 570,
    });
    expect(report.groundCoveragePct).toBe(47.5);
    expect(report.far).toBeCloseTo((570 + 340) / 1200, 2);
    expect(report.verdict).toBe('feasible');
    expect(report.checks).toEqual([
      expect.objectContaining({ level: 'ok', title: 'Fits the plot' }),
    ]);
    expect(report.timeline.months).toBeGreaterThan(6);
    expect(report.timeline.phases).toHaveLength(5);
  });

  it('warns when the plot size is missing and assumes 30x40', () => {
    const report = buildFeasibility(twoStorey, {});
    expect(report.plot).toMatchObject({
      widthFt: 30,
      depthFt: 40,
      assumed: true,
    });
    expect(report.verdict).toBe('review');
    expect(report.checks[0].title).toBe('Plot size not given');
  });

  it('flags rooms that overflow the plot as not feasible', () => {
    const cramped = plan([
      { name: 'Living room', size: '20x20 ft', floor: 'Ground floor' },
      { name: 'Garage', size: '12x20 ft', floor: 'Ground floor' },
    ]);
    const report = buildFeasibility(cramped, { plotSize: '20x25' });
    expect(report.verdict).toBe('not-feasible');
    expect(report.checks.map((c) => c.title)).toEqual(
      expect.arrayContaining(['Ground floor: rooms may not fit']),
    );
  });

  it('flags a bedroom floor without a bathroom and a tall house without a lift', () => {
    const tall = plan(
      [
        { name: 'Living room', size: '16x18 ft', floor: 'Ground floor' },
        { name: 'Bathroom', size: '6x8 ft', floor: 'Ground floor' },
        { name: 'Bedroom 2', size: '12x14 ft', floor: 'First floor' },
        { name: 'Gym', size: '12x14 ft', floor: 'Second floor' },
        { name: 'Swimming pool', size: '12x24 ft', floor: 'Roof / terrace' },
      ],
      ['Ground floor', 'First floor', 'Second floor', 'Roof / terrace'],
    );
    const report = buildFeasibility(tall, { plotSize: '40x60', features: [] });
    const titles = report.checks.map((c) => c.title);
    expect(titles).toContain('First floor: no bathroom');
    expect(titles).toContain('Consider a lift');
    // The pool is open-air: it adds no built-up area to the roof.
    expect(report.floors[3]).toMatchObject({
      builtUpAreaSqft: 0,
      openAreaSqft: 288,
    });

    const withLift = buildFeasibility(tall, {
      plotSize: '40x60',
      features: ['Lift'],
    });
    expect(withLift.checks.map((c) => c.title)).not.toContain(
      'Consider a lift',
    );
  });

  it('treats a bare number as plot area', () => {
    const report = buildFeasibility(twoStorey, { plotSize: '2400' });
    expect(report.plot.assumed).toBe(false);
    expect(report.plot.areaSqft).toBeGreaterThan(2300);
  });
});
