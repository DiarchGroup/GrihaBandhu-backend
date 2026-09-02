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
  materialSelections: [
    { assemblyCode: 'RCC_M25', materialId: 'ready-mix' },
    { assemblyCode: 'REBAR_FE500', materialId: 'tmt-fe500' },
    { assemblyCode: 'WALLING_UNITS', materialId: 'aac-block' },
    { assemblyCode: 'MASONRY_CEMENT', materialId: 'ppc-cement' },
    { assemblyCode: 'MASONRY_SAND', materialId: 'm-sand' },
    { assemblyCode: 'FLOOR_FINISH', materialId: 'vitrified-tile' },
    { assemblyCode: 'WALL_PUTTY_PRIMER', materialId: 'wall-primer' },
    { assemblyCode: 'INTERIOR_PAINT', materialId: 'asian-royale' },
    { assemblyCode: 'WINDOWS', materialId: 'upvc-window' },
  ],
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
  material('ppc-cement', 'PPC Cement', 'bag', 420),
  material('m-sand', 'M-Sand', 'cft', 54),
  material('vitrified-tile', 'Vitrified Floor Tile', 'sqft', 86),
  material('wall-primer', 'Wall Primer', 'kg', 32),
  material('asian-royale', 'Asian Royale Interior Emulsion', 'litre', 440),
  material('upvc-window', 'UPVC Window', 'sqft', 520),
];

describe('FloorPlanEstimatorService', () => {
  const service = new FloorPlanEstimatorService(new BoqCalculatorService());

  it('produces traceable direct, parametric, and provisional lines', () => {
    const result = service.estimate(BASE_INPUT, CATALOG, 'Delhi');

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
        source: 'CATALOG_SELECTION',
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
      'Delhi',
    );

    expect(result.assumptions.confirmedBuiltUpAreaSqM).toBe(52);
  });

  it('rejects a floor with neither built-up area nor complete rooms', () => {
    expect(() =>
      service.estimate(
        { ...BASE_INPUT, floors: [{ label: 'Ground floor' }] },
        CATALOG,
        'Delhi',
      ),
    ).toThrow(BadRequestException);
  });

  it('uses selected catalogue rates and imported rates only for allowances', () => {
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
        assemblyCode: 'ELECTRICAL_POINTS',
        label: 'State PWD electrical points',
        unit: 'point',
        sourceCategory: 'STATE_PWD_SOR' as const,
        sourceItemCode: 'PWD-4.2',
        location: 'Delhi',
        effectiveDate: new Date('2026-04-01'),
        baseRateInr: 70,
        adjustmentPercent: 0,
        rateBookVersion: 'PWD-2026',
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

    const result = service.estimate(BASE_INPUT, CATALOG, 'Delhi', rates);
    const rcc = result.lines.find((line) => line.assemblyCode === 'RCC_M25');
    const rebar = result.lines.find(
      (line) => line.assemblyCode === 'REBAR_FE500',
    );
    const electrical = result.lines.find(
      (line) => line.assemblyCode === 'ELECTRICAL_POINTS',
    );

    expect(rcc?.rateSnapshot.source).toBe('CATALOG_SELECTION');
    expect(rcc?.unitRateInr).toBe(5_400);
    expect(rebar?.rateSnapshot.source).toBe('CATALOG_SELECTION');
    expect(electrical?.rateSnapshot.source).toBe('STATE_PWD_SOR');
    expect(electrical?.unitRateInr).toBe(70);
    expect(result.rateBookVersions).toEqual(
      expect.arrayContaining(['GB-PARAMETRIC-2026.1', 'PWD-2026']),
    );
  });

  it('previews quantities and relevant material choices without creating lines', () => {
    const preview = service.preview(BASE_INPUT, CATALOG);
    const walling = preview.requirements.find(
      (line) => line.assemblyCode === 'WALLING_UNITS',
    );
    const labour = preview.requirements.find(
      (line) => line.assemblyCode === 'CONSTRUCTION_LABOUR',
    );

    expect(walling).toMatchObject({
      rawQuantity: 4500,
      requiresMaterialSelection: true,
    });
    expect(walling?.materialOptions.map((option) => option.id)).toEqual([
      'aac-block',
    ]);
    expect(labour).toMatchObject({
      requiresMaterialSelection: false,
      materialOptions: [],
    });
  });

  it('rejects estimate creation until every material requirement is selected', () => {
    expect(() =>
      service.estimate(
        { ...BASE_INPUT, materialSelections: [] },
        CATALOG,
        'Delhi',
      ),
    ).toThrow('Select a catalogue material for M25 Ready Mix Concrete');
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
