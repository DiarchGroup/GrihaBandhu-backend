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
    keywords: ['ready mix', 'm25'],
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
    keywords: ['tmt fe 500', 'reinforcement'],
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
    keywords: ['aac block', 'red brick', 'fly ash brick'],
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
    keywords: ['opc 53', 'ppc cement'],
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
    keywords: ['river sand', 'm-sand'],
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
    keywords: ['vitrified floor tile'],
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
    keywords: ['wall putty', 'primer'],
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
    keywords: ['interior', 'emulsion', 'royale'],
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

  estimate(
    input: GenerateEstimateFromPlannerDto,
    catalog: materials[],
    organizationId: string,
    location: string,
    importedRates: EstimateRateCandidate[] = [],
  ): GeneratedEstimate {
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
    const context: EstimateContext = {
      areaSqM: floorAreas.reduce((sum, area) => sum + area, 0),
      roomCount: rooms.length || input.floors.length * 4,
      bathroomCount: rooms.filter((room) => /bath|toilet|wc/i.test(room.name))
        .length,
      floorCount: input.floors.length,
      structuralSystem: input.structuralSystem,
      finishTier: input.finishTier,
      wallMaterial: `${input.externalWallMaterial} ${input.internalWallMaterial}`,
    };

    const generatedAt = new Date();
    const lines = ASSEMBLIES.map((assembly) => {
      const importedRate = this.resolveImportedRate(assembly, importedRates);
      const material = this.resolveMaterial(
        assembly,
        catalog,
        organizationId,
        context.wallMaterial,
      );
      const organizationMaterial =
        material?.organization_id === organizationId ? material : undefined;
      const chosenImported =
        importedRate?.sourceCategory === 'SUPPLIER_QUOTE' ||
        !organizationMaterial
          ? importedRate
          : undefined;
      const rawQuantity = roundQuantity(assembly.quantity(context));
      const unitRateInr = chosenImported
        ? Math.round(
            chosenImported.baseRateInr *
              (1 + chosenImported.adjustmentPercent / 100),
          )
        : (organizationMaterial?.rate_inr ??
          assembly.fallbackRate(input.finishTier));
      const calculated = this.boqCalculator.computeLine({
        quantity: rawQuantity,
        unitRateInr,
        wastagePercent: assembly.wastagePercent,
        marginPercent: 0,
        discountPercent: 0,
      });
      const rateSource = chosenImported
        ? chosenImported.sourceCategory
        : organizationMaterial
          ? 'ORGANIZATION_CATALOG'
          : 'PROVISIONAL_BENCHMARK';

      return {
        materialId: organizationMaterial?.id,
        label:
          chosenImported?.label ?? organizationMaterial?.name ?? assembly.label,
        category: assembly.category,
        unit:
          chosenImported?.unit ?? organizationMaterial?.unit ?? assembly.unit,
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
            chosenImported?.sourceItemCode ??
            organizationMaterial?.id ??
            assembly.code,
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

  private resolveMaterial(
    assembly: Assembly,
    catalog: materials[],
    organizationId: string,
    wallMaterial: string,
  ): materials | undefined {
    const candidates = catalog.filter(
      (material) =>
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
        material.name.toLowerCase().includes(word),
      );
    return candidates.find(
      (material) =>
        material.organization_id === organizationId && matches(material),
    );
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
