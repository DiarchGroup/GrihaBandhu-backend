import { BadRequestException, Injectable } from '@nestjs/common';
import type { materials } from '../../generated/prisma/client';
import { BoqCalculatorService } from '../boq/boq-calculator.service';
import type { GenerateEstimateFromPlannerDto } from './dto/generate-estimate-from-planner.dto';

export const ESTIMATOR_CALCULATION_VERSION = 1;
export const ESTIMATOR_RATE_BOOK_VERSION = 'GB-PARAMETRIC-2026.1';

const SQFT_PER_SQM = 10.7639104167;

type Confidence = 'DIRECT' | 'PARAMETRIC' | 'PROVISIONAL';

interface Assembly {
  code: string;
  label: string;
  category: string;
  unit: string;
  materialIds?: string[];
  keywords?: string[];
  confidence: Confidence;
  wastagePercent: number;
  fallbackRate: (tier: GenerateEstimateFromPlannerDto['finishTier']) => number;
  quantity: (context: EstimateContext) => number;
}

interface EstimateContext {
  areaSqM: number;
  roomCount: number;
  bathroomCount: number;
  floorCount: number;
  structuralSystem: GenerateEstimateFromPlannerDto['structuralSystem'];
  finishTier: GenerateEstimateFromPlannerDto['finishTier'];
  wallMaterial: string;
}

interface EstimateMeasurements {
  context: EstimateContext;
  floorAreas: number[];
}

export interface GeneratedEstimateLine {
  materialId?: string;
  label: string;
  category: string;
  unit: string;
  quantity: number;
  rawQuantity: number;
  effectiveQuantity: number;
  unitRateInr: number;
  wastagePercent: number;
  taxableAmountInr: number;
  calculationVersion: number;
  rateSnapshot: Record<string, unknown>;
  assemblyCode: string;
  confidenceClass: Confidence;
  formulaVersion: number;
  calculationInputs: Record<string, unknown>;
  isProvisional: boolean;
  sourceCategory: string;
}

export interface GeneratedEstimate {
  lines: GeneratedEstimateLine[];
  assumptions: Record<string, unknown>;
  confidenceSummary: Record<Confidence, number>;
  exclusions: string[];
  costLowInr: number;
  costHighInr: number;
  rateBookVersions: string[];
}

export interface EstimateMaterialOption {
  id: string;
  name: string;
  category: string;
  unit: string;
  rateInr: number;
}

export interface EstimateQuantityRequirement {
  assemblyCode: string;
  label: string;
  category: string;
  unit: string;
  rawQuantity: number;
  effectiveQuantity: number;
  wastagePercent: number;
  confidenceClass: Confidence;
  requiresMaterialSelection: boolean;
  materialOptions: EstimateMaterialOption[];
}

export interface EstimateQuantityPreview {
  requirements: EstimateQuantityRequirement[];
}

export interface EstimateRateCandidate {
  assemblyCode: string;
  label: string;
  unit: string;
  sourceCategory:
    'SUPPLIER_QUOTE' | 'STATE_PWD_SOR' | 'CPWD_DSR_DAR' | 'CPWD_PAR';
  sourceItemCode: string;
  location: string;
  effectiveDate: Date;
  baseRateInr: number;
  adjustmentPercent: number;
  rateBookVersion: string;
}

const tierRate =
  (economy: number, standard: number, premium: number) =>
  (tier: GenerateEstimateFromPlannerDto['finishTier']) =>
    tier === 'ECONOMY' ? economy : tier === 'PREMIUM' ? premium : standard;

const ASSEMBLIES: Assembly[] = [
  {
    code: 'RCC_M25',
    label: 'M25 Ready Mix Concrete',
    category: 'Civil and structural',
    unit: 'cum',
    materialIds: ['ready-mix'],
    keywords: ['ready mix', 'm25', 'concrete'],
    confidence: 'PARAMETRIC',
    wastagePercent: 3,
    fallbackRate: tierRate(5_200, 5_400, 5_800),
    quantity: (c) =>
      c.areaSqM * (c.structuralSystem === 'RCC_FRAME' ? 0.12 : 0.07),
  },
  {
    code: 'REBAR_FE500',
    label: 'TMT Fe 500 Reinforcement Steel',
    category: 'Civil and structural',
    unit: 'kg',
    materialIds: ['tmt-fe500'],
    keywords: ['tmt fe 500', 'reinforcement', 'tmt', 'steel'],
    confidence: 'PARAMETRIC',
    wastagePercent: 5,
    fallbackRate: tierRate(59, 61, 66),
    quantity: (c) => c.areaSqM * (c.structuralSystem === 'RCC_FRAME' ? 40 : 20),
  },
  {
    code: 'WALLING_UNITS',
    label: 'Walling Units',
    category: 'Masonry',
    unit: 'piece',
    materialIds: ['aac-block', 'red-brick'],
    keywords: ['aac block', 'red brick', 'fly ash brick', 'block', 'brick'],
    confidence: 'PARAMETRIC',
    wastagePercent: 5,
    fallbackRate: tierRate(7, 9, 12),
    quantity: (c) => c.areaSqM * (c.structuralSystem === 'RCC_FRAME' ? 45 : 60),
  },
  {
    code: 'MASONRY_CEMENT',
    label: 'Cement for Masonry and Plaster',
    category: 'Masonry',
    unit: 'bag',
    materialIds: ['opc-53', 'ppc-cement'],
    keywords: ['opc 53', 'ppc cement', 'cement'],
    confidence: 'PARAMETRIC',
    wastagePercent: 3,
    fallbackRate: tierRate(385, 420, 450),
    quantity: (c) => c.areaSqM * 1.5,
  },
  {
    code: 'MASONRY_SAND',
    label: 'Sand for Masonry and Plaster',
    category: 'Masonry',
    unit: 'cft',
    materialIds: ['river-sand', 'm-sand'],
    keywords: ['river sand', 'm-sand', 'sand'],
    confidence: 'PARAMETRIC',
    wastagePercent: 5,
    fallbackRate: tierRate(46, 54, 62),
    quantity: (c) => c.areaSqM * 3,
  },
  {
    code: 'FLOOR_FINISH',
    label: 'Vitrified Floor Tile',
    category: 'Flooring and tiling',
    unit: 'sqft',
    materialIds: ['vitrified-tile'],
    keywords: ['vitrified floor tile', 'tile'],
    confidence: 'DIRECT',
    wastagePercent: 8,
    fallbackRate: tierRate(60, 86, 160),
    quantity: (c) => c.areaSqM * SQFT_PER_SQM,
  },
  {
    code: 'WALL_PUTTY_PRIMER',
    label: 'Wall Putty and Primer',
    category: 'Finishes',
    unit: 'kg',
    materialIds: ['wall-primer'],
    keywords: ['wall putty', 'primer', 'putty'],
    confidence: 'PARAMETRIC',
    wastagePercent: 5,
    fallbackRate: tierRate(28, 32, 42),
    quantity: (c) => c.areaSqM * 3.84,
  },
  {
    code: 'INTERIOR_PAINT',
    label: 'Interior Emulsion Paint',
    category: 'Finishes',
    unit: 'litre',
    materialIds: ['asian-royale'],
    keywords: ['interior', 'emulsion', 'royale', 'paint'],
    confidence: 'PARAMETRIC',
    wastagePercent: 5,
    fallbackRate: tierRate(280, 440, 650),
    quantity: (c) => c.areaSqM * 0.64,
  },
  {
    code: 'WINDOWS',
    label: 'UPVC Windows',
    category: 'Doors and windows',
    unit: 'sqft',
    materialIds: ['upvc-window'],
    keywords: ['upvc', 'window'],
    confidence: 'PARAMETRIC',
    wastagePercent: 3,
    fallbackRate: tierRate(420, 520, 760),
    quantity: (c) => c.areaSqM * 1.08,
  },
  {
    code: 'ELECTRICAL_POINTS',
    label: 'Electrical Points Allowance',
    category: 'Electrical allowance',
    unit: 'point',
    confidence: 'PROVISIONAL',
    wastagePercent: 0,
    fallbackRate: tierRate(1_200, 1_800, 2_600),
    quantity: (c) => Math.max(12, c.roomCount * 4 + c.floorCount * 6),
  },
  {
    code: 'PLUMBING_FIXTURES',
    label: 'Plumbing and Sanitary Fixtures Allowance',
    category: 'Plumbing allowance',
    unit: 'point',
    confidence: 'PROVISIONAL',
    wastagePercent: 0,
    fallbackRate: tierRate(6_500, 9_000, 13_000),
    quantity: (c) => Math.max(4, c.bathroomCount * 4 + c.floorCount * 2),
  },
  {
    code: 'CONSTRUCTION_LABOUR',
    label: 'Construction Labour Allowance',
    category: 'Labour allowance',
    unit: 'sqm',
    confidence: 'PROVISIONAL',
    wastagePercent: 0,
    fallbackRate: tierRate(6_000, 8_500, 12_000),
    quantity: (c) => c.areaSqM,
  },
  {
    code: 'PRELIMINARIES',
    label: 'Equipment, Preliminaries and External Works Allowance',
    category: 'Provisional allowance',
    unit: 'sqm',
    confidence: 'PROVISIONAL',
    wastagePercent: 0,
    fallbackRate: tierRate(750, 1_000, 1_500),
    quantity: (c) => c.areaSqM,
  },
];

@Injectable()
export class FloorPlanEstimatorService {
  constructor(private readonly boqCalculator: BoqCalculatorService) {}

  preview(
    input: GenerateEstimateFromPlannerDto,
    catalog: materials[],
  ): EstimateQuantityPreview {
    const { context } = this.measure(input);
    return {
      requirements: ASSEMBLIES.map((assembly) => {
        const rawQuantity = roundQuantity(assembly.quantity(context));
        const calculated = this.boqCalculator.computeLine({
          quantity: rawQuantity,
          unitRateInr: 0,
          wastagePercent: assembly.wastagePercent,
          marginPercent: 0,
          discountPercent: 0,
        });
        const requiresMaterialSelection = !!assembly.materialIds?.length;
        return {
          assemblyCode: assembly.code,
          label: assembly.label,
          category: assembly.category,
          unit: assembly.unit,
          rawQuantity,
          effectiveQuantity: calculated.effectiveQuantity,
          wastagePercent: assembly.wastagePercent,
          confidenceClass: assembly.confidence,
          requiresMaterialSelection,
          materialOptions: requiresMaterialSelection
            ? this.materialOptions(assembly, catalog, context.wallMaterial)
            : [],
        };
      }),
    };
  }

  estimate(
    input: GenerateEstimateFromPlannerDto,
    catalog: materials[],
    location: string,
    importedRates: EstimateRateCandidate[] = [],
  ): GeneratedEstimate {
    const { context, floorAreas } = this.measure(input);
    const selectedMaterials = this.selectedMaterials(input, catalog, context);

    const generatedAt = new Date();
    const lines = ASSEMBLIES.map((assembly) => {
      const material = selectedMaterials.get(assembly.code);
      const chosenImported = material
        ? undefined
        : this.resolveImportedRate(assembly, importedRates);
      const rawQuantity = roundQuantity(assembly.quantity(context));
      const unitRateInr = chosenImported
        ? Math.round(
            chosenImported.baseRateInr *
              (1 + chosenImported.adjustmentPercent / 100),
          )
        : (material?.rate_inr ?? assembly.fallbackRate(input.finishTier));
      const calculated = this.boqCalculator.computeLine({
        quantity: rawQuantity,
        unitRateInr,
        wastagePercent: assembly.wastagePercent,
        marginPercent: 0,
        discountPercent: 0,
      });
      const rateSource = chosenImported
        ? chosenImported.sourceCategory
        : material
          ? 'CATALOG_SELECTION'
          : 'PROVISIONAL_BENCHMARK';

      return {
        materialId: material?.id,
        label: chosenImported?.label ?? material?.name ?? assembly.label,
        category: material?.category ?? assembly.category,
        unit: chosenImported?.unit ?? material?.unit ?? assembly.unit,
        quantity: rawQuantity,
        rawQuantity,
        effectiveQuantity: calculated.effectiveQuantity,
        unitRateInr,
        wastagePercent: assembly.wastagePercent,
        taxableAmountInr: calculated.taxableAmountInr,
        calculationVersion: calculated.calculationVersion,
        rateSnapshot: {
          ...calculated.rateSnapshot,
          source: rateSource,
          sourceItemCode:
            chosenImported?.sourceItemCode ?? material?.id ?? assembly.code,
          location: chosenImported?.location ?? location,
          effectiveAt:
            chosenImported?.effectiveDate.toISOString() ??
            generatedAt.toISOString(),
          baseRateInr: chosenImported?.baseRateInr ?? unitRateInr,
          adjustmentPercent: chosenImported?.adjustmentPercent ?? 0,
          rateBookVersion:
            chosenImported?.rateBookVersion ?? ESTIMATOR_RATE_BOOK_VERSION,
        },
        assemblyCode: assembly.code,
        confidenceClass: assembly.confidence,
        formulaVersion: ESTIMATOR_CALCULATION_VERSION,
        calculationInputs: {
          totalBuiltUpAreaSqM: context.areaSqM,
          floorAreasSqM: floorAreas,
          floorHeightM: input.floorHeightM,
          structuralSystem: input.structuralSystem,
          finishTier: input.finishTier,
          externalWallMaterial: input.externalWallMaterial,
          externalWallThicknessMm: input.externalWallThicknessMm,
          internalWallMaterial: input.internalWallMaterial,
          internalWallThicknessMm: input.internalWallThicknessMm,
        },
        isProvisional: assembly.confidence === 'PROVISIONAL',
        sourceCategory: rateSource,
      } satisfies GeneratedEstimateLine;
    });

    const subtotal = lines.reduce(
      (sum, line) => sum + line.taxableAmountInr,
      0,
    );
    const confidenceSummary = lines.reduce(
      (summary, line) => {
        summary[line.confidenceClass] += 1;
        return summary;
      },
      { DIRECT: 0, PARAMETRIC: 0, PROVISIONAL: 0 } as Record<
        Confidence,
        number
      >,
    );

    return {
      lines,
      assumptions: {
        confirmedBuiltUpAreaSqM: roundQuantity(context.areaSqM),
        floorHeightM: input.floorHeightM,
        structuralSystem: input.structuralSystem,
        externalWallMaterial: input.externalWallMaterial,
        externalWallThicknessMm: input.externalWallThicknessMm,
        internalWallMaterial: input.internalWallMaterial,
        internalWallThicknessMm: input.internalWallThicknessMm,
        finishTier: input.finishTier,
        projectLocation: input.projectLocation,
        measurementBasis: 'Confirmed dimensions; IS 1200-aligned categories',
      },
      confidenceSummary,
      exclusions: [
        'Soil investigation and foundation design',
        'Structural member and reinforcement schedules',
        'Detailed electrical and plumbing routing',
        'Authority fees, land, finance, and escalation after the rate date',
      ],
      costLowInr: Math.round(subtotal * 0.85),
      costHighInr: Math.round(subtotal * 1.2),
      rateBookVersions: [
        ...new Set(
          lines.map((line) => String(line.rateSnapshot.rateBookVersion)),
        ),
      ],
    };
  }

  private resolveImportedRate(
    assembly: Assembly,
    rates: EstimateRateCandidate[],
  ): EstimateRateCandidate | undefined {
    const priorities: Record<EstimateRateCandidate['sourceCategory'], number> =
      {
        SUPPLIER_QUOTE: 0,
        STATE_PWD_SOR: 2,
        CPWD_DSR_DAR: 3,
        CPWD_PAR: 4,
      };
    return rates
      .filter(
        (rate) =>
          rate.assemblyCode === assembly.code &&
          normalizeUnit(rate.unit) === normalizeUnit(assembly.unit),
      )
      .sort(
        (a, b) =>
          priorities[a.sourceCategory] - priorities[b.sourceCategory] ||
          b.effectiveDate.getTime() - a.effectiveDate.getTime(),
      )[0];
  }

  private measure(input: GenerateEstimateFromPlannerDto): EstimateMeasurements {
    if (!input.floors.length || input.floors.length > 5) {
      throw new BadRequestException('Provide between one and five floors');
    }
    const areaFactor = input.dimensionUnit === 'ft' ? 1 / SQFT_PER_SQM : 1;
    const floorAreas = input.floors.map((floor) => {
      const roomArea = (floor.rooms ?? []).reduce(
        (sum, room) => sum + room.length * room.width,
        0,
      );
      const raw = floor.builtUpArea ?? roomArea;
      if (!Number.isFinite(raw) || raw <= 0) {
        throw new BadRequestException(
          `Confirm built-up area or complete room dimensions for ${floor.label}`,
        );
      }
      return raw * areaFactor;
    });
    const rooms = input.floors.flatMap((floor) => floor.rooms ?? []);
    return {
      floorAreas,
      context: {
        areaSqM: floorAreas.reduce((sum, area) => sum + area, 0),
        roomCount: rooms.length || input.floors.length * 4,
        bathroomCount: rooms.filter((room) => /bath|toilet|wc/i.test(room.name))
          .length,
        floorCount: input.floors.length,
        structuralSystem: input.structuralSystem,
        finishTier: input.finishTier,
        wallMaterial: `${input.externalWallMaterial} ${input.internalWallMaterial}`,
      },
    };
  }

  private selectedMaterials(
    input: GenerateEstimateFromPlannerDto,
    catalog: materials[],
    context: EstimateContext,
  ): Map<string, materials> {
    const selections = new Map<string, string>();
    for (const selection of input.materialSelections ?? []) {
      if (selections.has(selection.assemblyCode)) {
        throw new BadRequestException(
          `Select only one material for ${selection.assemblyCode}`,
        );
      }
      selections.set(selection.assemblyCode, selection.materialId);
    }

    const selected = new Map<string, materials>();
    for (const assembly of ASSEMBLIES) {
      if (!assembly.materialIds?.length) {
        if (selections.has(assembly.code)) {
          throw new BadRequestException(
            `${assembly.code} does not accept a catalogue material`,
          );
        }
        continue;
      }
      const materialId = selections.get(assembly.code);
      if (!materialId) {
        throw new BadRequestException(
          `Select a catalogue material for ${assembly.label}`,
        );
      }
      const material = this.materialOptions(
        assembly,
        catalog,
        context.wallMaterial,
      ).find((option) => option.id === materialId);
      if (!material) {
        throw new BadRequestException(
          `Material ${materialId} is not available for ${assembly.label}`,
        );
      }
      selected.set(
        assembly.code,
        catalog.find((item) => item.id === material.id)!,
      );
      selections.delete(assembly.code);
    }
    if (selections.size) {
      throw new BadRequestException(
        `Unknown material requirement ${selections.keys().next().value}`,
      );
    }
    return selected;
  }

  private materialOptions(
    assembly: Assembly,
    catalog: materials[],
    wallMaterial: string,
  ): EstimateMaterialOption[] {
    const candidates = catalog.filter(
      (material) =>
        material.item_type === 'MATERIAL' &&
        normalizeUnit(material.unit) === normalizeUnit(assembly.unit),
    );
    const preferredWallId = /aac/i.test(wallMaterial)
      ? 'aac-block'
      : 'red-brick';
    const ids =
      assembly.code === 'WALLING_UNITS'
        ? [preferredWallId]
        : (assembly.materialIds ?? []);
    const matches = (material: materials) =>
      ids.includes(material.id) ||
      (assembly.keywords ?? []).some((word) =>
        `${material.name} ${material.category}`.toLowerCase().includes(word),
      );
    const rank = (material: materials) => (ids.includes(material.id) ? 0 : 1);
    return candidates
      .filter(matches)
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
      .map((material) => ({
        id: material.id,
        name: material.name,
        category: material.category,
        unit: material.unit,
        rateInr: material.rate_inr,
      }));
  }
}

function normalizeUnit(unit: string): string {
  const normalized = unit.trim().toLowerCase();
  if (normalized === 'm2' || normalized === 'sq m') return 'sqm';
  if (normalized === 'm3' || normalized === 'cu m') return 'cum';
  return normalized;
}

function roundQuantity(value: number): number {
  return Math.round(value * 1000) / 1000;
}
