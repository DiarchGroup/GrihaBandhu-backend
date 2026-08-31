import { BadRequestException } from '@nestjs/common';
import type { materials } from '../../generated/prisma/client';
import { BoqCalculatorService } from '../boq/boq-calculator.service';
import type { GenerateEstimateFromPlannerDto } from './dto/generate-estimate-from-planner.dto';
import { FloorPlanEstimatorService } from './floor-plan-estimator.service';

const BASE_INPUT: GenerateEstimateFromPlannerDto = {
  plannerSessionId: 'planner_1',
  designRevision: 'revision_1',
  projectLocation: 'Delhi',
  dimensionUnit: 'm',
  plotWidth: 12,
  plotDepth: 18,
  floorHeightM: 3,
  structuralSystem: 'RCC_FRAME',
  externalWallMaterial: 'AAC block',
  externalWallThicknessMm: 200,
  internalWallMaterial: 'AAC block',
  internalWallThicknessMm: 100,
  finishTier: 'STANDARD',
  floors: [
    {
      label: 'Ground floor',
      builtUpArea: 100,
      rooms: [
        { name: 'Bedroom', length: 4, width: 4 },
        { name: 'Bathroom', length: 2, width: 2 },
      ],
    },
  ],
};

const CATALOG = [
  material('ready-mix', 'M25 Ready Mix Concrete', 'cum', 5400),
  material('tmt-fe500', 'TMT Fe 500 Steel', 'kg', 61),
  material('aac-block', 'AAC Blocks', 'piece', 72),
  material('vitrified-tile', 'Vitrified Floor Tile', 'sqft', 86),
];

describe('FloorPlanEstimatorService', () => {
  const service = new FloorPlanEstimatorService(new BoqCalculatorService());

  it('produces traceable direct, parametric, and provisional lines', () => {
    const result = service.estimate(BASE_INPUT, CATALOG, 'org_1', 'Delhi');

    expect(result.confidenceSummary.DIRECT).toBeGreaterThan(0);
    expect(result.confidenceSummary.PARAMETRIC).toBeGreaterThan(0);
    expect(result.confidenceSummary.PROVISIONAL).toBeGreaterThan(0);
    expect(result.costLowInr).toBeLessThan(result.costHighInr);

    const concrete = result.lines.find(
      (line) => line.assemblyCode === 'RCC_M25',
    );
    expect(concrete).toMatchObject({
      materialId: 'ready-mix',
      rawQuantity: 12,
      confidenceClass: 'PARAMETRIC',
    });
    expect(concrete?.rateSnapshot).toEqual(
      expect.objectContaining({
        source: 'ORGANIZATION_CATALOG',
        sourceItemCode: 'ready-mix',
        location: 'Delhi',
      }),
    );
  });

  it('converts confirmed square feet to canonical square metres', () => {
    const result = service.estimate(
      {
        ...BASE_INPUT,
        dimensionUnit: 'ft',
        plotWidth: 30,
        plotDepth: 40,
        floors: [{ label: 'Ground floor', builtUpArea: 1076.391 }],
      },
      CATALOG,
      'org_1',
      'Delhi',
    );

    expect(result.assumptions.confirmedBuiltUpAreaSqM).toBeCloseTo(100, 2);
    expect(
      result.lines.find((line) => line.assemblyCode === 'FLOOR_FINISH')
        ?.rawQuantity,
    ).toBeCloseTo(1076.391, 2);
  });

  it('uses complete room dimensions when built-up area is omitted', () => {
    const result = service.estimate(
      {
        ...BASE_INPUT,
        floors: [
          {
            label: 'Ground floor',
            rooms: [
              { name: 'Living', length: 5, width: 4 },
              { name: 'Bedroom', length: 4, width: 4 },
            ],
          },
          {
            label: 'First floor',
            rooms: [{ name: 'Bedroom', length: 4, width: 4 }],
          },
        ],
      },
      CATALOG,
      'org_1',
      'Delhi',
    );

    expect(result.assumptions.confirmedBuiltUpAreaSqM).toBe(52);
  });

  it('rejects a floor with neither built-up area nor complete rooms', () => {
    expect(() =>
      service.estimate(
        { ...BASE_INPUT, floors: [{ label: 'Ground floor' }] },
        CATALOG,
        'org_1',
        'Delhi',
      ),
    ).toThrow(BadRequestException);
  });

  it('applies supplier, organization catalog, State PWD, and CPWD precedence', () => {
    const rates = [
      {
        assemblyCode: 'RCC_M25',
        label: 'CPWD M25',
        unit: 'cum',
        sourceCategory: 'CPWD_DSR_DAR' as const,
        sourceItemCode: 'CPWD-5.33',
        location: 'Delhi',
        effectiveDate: new Date('2026-01-01'),
        baseRateInr: 6_000,
        adjustmentPercent: 10,
        rateBookVersion: 'CPWD-2026',
      },
      {
        assemblyCode: 'MASONRY_SAND',
        label: 'State PWD sand',
        unit: 'cft',
        sourceCategory: 'STATE_PWD_SOR' as const,
        sourceItemCode: 'PWD-4.2',
        location: 'Delhi',
        effectiveDate: new Date('2026-04-01'),
        baseRateInr: 70,
        adjustmentPercent: 0,
        rateBookVersion: 'PWD-2026',
      },
      {
        assemblyCode: 'WINDOWS',
        label: 'CPWD uPVC windows',
        unit: 'sqft',
        sourceCategory: 'CPWD_PAR' as const,
        sourceItemCode: 'PAR-WINDOW',
        location: 'India',
        effectiveDate: new Date('2026-01-01'),
        baseRateInr: 4_000,
        adjustmentPercent: 5,
        rateBookVersion: 'PAR-2026',
      },
      {
        assemblyCode: 'RCC_M25',
        label: 'Project supplier M25',
        unit: 'cum',
        sourceCategory: 'SUPPLIER_QUOTE' as const,
        sourceItemCode: 'QUOTE-17',
        location: 'Delhi',
        effectiveDate: new Date('2026-05-01'),
        baseRateInr: 5_900,
        adjustmentPercent: 0,
        rateBookVersion: 'QUOTE-17',
      },
    ];

    const result = service.estimate(
      BASE_INPUT,
      CATALOG,
      'org_1',
      'Delhi',
      rates,
    );
    const rcc = result.lines.find((line) => line.assemblyCode === 'RCC_M25');
    const rebar = result.lines.find(
      (line) => line.assemblyCode === 'REBAR_FE500',
    );
    const sand = result.lines.find(
      (line) => line.assemblyCode === 'MASONRY_SAND',
    );
    const windows = result.lines.find(
      (line) => line.assemblyCode === 'WINDOWS',
    );

    expect(rcc?.rateSnapshot.source).toBe('SUPPLIER_QUOTE');
    expect(rcc?.unitRateInr).toBe(5_900);
    expect(rebar?.rateSnapshot.source).toBe('ORGANIZATION_CATALOG');
    expect(sand?.rateSnapshot.source).toBe('STATE_PWD_SOR');
    expect(windows?.rateSnapshot.source).toBe('CPWD_PAR');
    expect(windows?.unitRateInr).toBe(4_200);
    expect(result.rateBookVersions).toEqual(
      expect.arrayContaining(['QUOTE-17', 'PWD-2026', 'PAR-2026']),
    );
  });
});

function material(
  id: string,
  name: string,
  unit: string,
  rateInr: number,
): materials {
  return {
    id,
    organization_id: 'org_1',
    name,
    category: 'test',
    unit,
    rate_inr: rateInr,
    selected: 0,
    description: '',
    item_type: 'MATERIAL',
    hsn_sac_code: null,
    supplier_id: null,
  };
}
