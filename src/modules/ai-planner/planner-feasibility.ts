import { parsePlot } from '../../infrastructure/ai/langchain-ai.provider';
import type { PersistablePlan } from './planner-plan.mapper';
import type {
  FeasibilityCheck,
  FeasibilityRoom,
  PlannerFeasibility,
} from './planner-response.types';

// Indicative limits only. Real coverage/FAR rules vary by city, zone, plot size
// and road width; the report says so and never presents these as approvals.
export const INDICATIVE_MAX_GROUND_COVERAGE_PCT = 65;
export const INDICATIVE_MAX_FAR = 2;
// Built-up area is carpet area plus walls and circulation. 0.8 is the usual
// rule of thumb for Indian residential plans.
const CARPET_TO_BUILT_UP = 0.8;
// Mirrors USABLE_FRACTION in floor-room-allocator: beyond this share of the
// plot, rooms stop fitting once stairs and walls are drawn.
const MAX_ROOM_SHARE_OF_PLOT = 0.75;
// From G+3 upward a lift stops being a luxury for elderly residents.
const LIFT_RECOMMENDED_FROM_FLOORS = 4;

const DEFAULT_PLOT = '30x40';
const OPEN_AIR = /pool|terrace|deck|garden|courtyard|balcony|lawn/i;
const BEDROOM = /bed ?room/i;
const BATHROOM = /bath|toilet|powder|wash ?room|\bwc\b/i;

const DISCLAIMER =
  'Indicative concept check only. Coverage, FAR, setbacks and height limits depend on your local development authority; confirm with a licensed architect before applying for approval.';

export interface FeasibilityPreferences {
  plotSize?: unknown;
  features?: unknown;
}

/**
 * Deterministic feasibility read-out for a generated plan. Uses only the room
 * sizes the plan already states, so the same plan always yields the same report.
 */
export function buildFeasibility(
  plan: PersistablePlan,
  preferences: FeasibilityPreferences,
): Omit<PlannerFeasibility, 'sessionId'> {
  const plotInput =
    typeof preferences.plotSize === 'string' ? preferences.plotSize.trim() : '';
  const plotAssumed = !hasUsablePlot(plotInput);
  const { plotWidth, plotDepth } = parsePlot(
    plotAssumed ? DEFAULT_PLOT : plotInput,
  );
  const plotArea = plotWidth * plotDepth;

  const floorLabels = plan.floors.length
    ? plan.floors
    : [...new Set(plan.rooms.map((r) => r.floor).filter(Boolean))];

  const floors = floorLabels.map((label) => {
    const rooms = plan.rooms
      .filter((r) => r.floor === label)
      .map((r) => toFeasibilityRoom(r.name, r.size));
    const carpet = sum(
      rooms.filter((r) => !r.openAir).map((r) => r.areaSqft ?? 0),
    );
    const openArea = sum(
      rooms.filter((r) => r.openAir).map((r) => r.areaSqft ?? 0),
    );
    return {
      floor: label,
      rooms,
      carpetAreaSqft: round(carpet),
      builtUpAreaSqft: round(Math.min(plotArea, carpet / CARPET_TO_BUILT_UP)),
      openAreaSqft: round(openArea),
    };
  });

  const totalCarpet = sum(floors.map((f) => f.carpetAreaSqft));
  const totalBuiltUp = sum(floors.map((f) => f.builtUpAreaSqft));
  const groundBuiltUp = floors[0]?.builtUpAreaSqft ?? 0;
  const groundCoveragePct = round((groundBuiltUp / plotArea) * 100, 1);
  const far = round(totalBuiltUp / plotArea, 2);

  const checks = buildChecks({
    plotAssumed,
    plotWidth,
    plotDepth,
    plotArea,
    floors,
    groundCoveragePct,
    far,
    features: Array.isArray(preferences.features)
      ? preferences.features.filter((f): f is string => typeof f === 'string')
      : [],
  });

  return {
    plot: {
      widthFt: plotWidth,
      depthFt: plotDepth,
      areaSqft: plotArea,
      assumed: plotAssumed,
    },
    floors,
    totals: {
      carpetAreaSqft: round(totalCarpet),
      builtUpAreaSqft: round(totalBuiltUp),
    },
    groundCoveragePct,
    far,
    limits: {
      maxGroundCoveragePct: INDICATIVE_MAX_GROUND_COVERAGE_PCT,
      maxFar: INDICATIVE_MAX_FAR,
      basis: 'indicative',
    },
    timeline: buildTimeline(floors.length, totalBuiltUp),
    checks,
    verdict: checks.some((c) => c.level === 'risk')
      ? 'not-feasible'
      : checks.some((c) => c.level === 'warn')
        ? 'review'
        : 'feasible',
    disclaimer: DISCLAIMER,
  };
}

function hasUsablePlot(input: string): boolean {
  if (!input) return false;
  if (/(\d+)\s*[x×]\s*(\d+)/i.test(input)) return true;
  const area = Number(input);
  return Number.isFinite(area) && area > 0;
}

// Plan sizes come from sizeRooms ("14x16 ft", "open") or, for older sessions,
// free model text. Unknown formats stay unsized rather than guessed.
export function toFeasibilityRoom(name: string, size: string): FeasibilityRoom {
  const openAir = OPEN_AIR.test(name) || /^open$/i.test(size.trim());
  const wxd = size.match(/(\d+(?:\.\d+)?)\s*'?\s*[x×]\s*(\d+(?:\.\d+)?)/i);
  if (wxd) {
    const widthFt = Number(wxd[1]);
    const depthFt = Number(wxd[2]);
    return {
      name,
      widthFt,
      depthFt,
      areaSqft: round(widthFt * depthFt),
      openAir,
    };
  }
  const area = size.match(/(\d+(?:\.\d+)?)\s*(?:sq\.?\s*ft|sqft|sft)/i);
  if (area) {
    const areaSqft = Number(area[1]);
    const side = round(Math.sqrt(areaSqft), 1);
    return { name, widthFt: side, depthFt: side, areaSqft, openAir };
  }
  return { name, widthFt: null, depthFt: null, areaSqft: null, openAir };
}

interface CheckInput {
  plotAssumed: boolean;
  plotWidth: number;
  plotDepth: number;
  plotArea: number;
  floors: PlannerFeasibility['floors'];
  groundCoveragePct: number;
  far: number;
  features: string[];
}

function buildChecks(input: CheckInput): FeasibilityCheck[] {
  const checks: FeasibilityCheck[] = [];

  if (input.plotAssumed) {
    checks.push({
      level: 'warn',
      title: 'Plot size not given',
      detail: `Figures assume a ${input.plotWidth} x ${input.plotDepth} ft plot. Add your plot size for an accurate check.`,
    });
  }

  for (const floor of input.floors) {
    const share = floor.carpetAreaSqft / input.plotArea;
    if (share > MAX_ROOM_SHARE_OF_PLOT) {
      checks.push({
        level: 'risk',
        title: `${floor.floor}: rooms may not fit`,
        detail: `Rooms need ${floor.carpetAreaSqft} sq ft, ${Math.round(share * 100)}% of the plot, leaving too little for walls, stairs and passages. Drop or shrink a room.`,
      });
    }
    const oversized = floor.rooms.find(
      (r) =>
        r.widthFt !== null &&
        r.depthFt !== null &&
        Math.min(r.widthFt, r.depthFt) >
          Math.min(input.plotWidth, input.plotDepth),
    );
    if (oversized) {
      checks.push({
        level: 'risk',
        title: `${floor.floor}: ${oversized.name} is wider than the plot`,
        detail: `${oversized.widthFt} x ${oversized.depthFt} ft cannot sit on a ${input.plotWidth} x ${input.plotDepth} ft plot in either direction.`,
      });
    }
    const hasBedroom = floor.rooms.some((r) => BEDROOM.test(r.name));
    const hasBath = floor.rooms.some((r) => BATHROOM.test(r.name));
    if (hasBedroom && !hasBath) {
      checks.push({
        level: 'warn',
        title: `${floor.floor}: no bathroom`,
        detail:
          'This floor has bedrooms but no bathroom or toilet. Add one so residents do not need the stairs at night.',
      });
    }
  }

  if (input.groundCoveragePct > INDICATIVE_MAX_GROUND_COVERAGE_PCT) {
    checks.push({
      level: 'warn',
      title: 'Ground coverage is high',
      detail: `The ground floor covers ${input.groundCoveragePct}% of the plot. Many authorities cap residential coverage near ${INDICATIVE_MAX_GROUND_COVERAGE_PCT}%; setbacks may force a smaller footprint.`,
    });
  }

  if (input.far > INDICATIVE_MAX_FAR) {
    checks.push({
      level: 'warn',
      title: 'FAR may exceed local limits',
      detail: `Total built-up area is ${input.far}x the plot area. Typical residential FAR is ${INDICATIVE_MAX_FAR} or below unless you buy premium FAR.`,
    });
  }

  if (
    input.floors.length >= LIFT_RECOMMENDED_FROM_FLOORS &&
    !input.features.some((f) => /lift|elevator/i.test(f))
  ) {
    checks.push({
      level: 'warn',
      title: 'Consider a lift',
      detail: `${input.floors.length} floors without a lift is a long climb. Reserve a 5 x 5 ft shaft now even if you install it later.`,
    });
  }

  if (!checks.length) {
    checks.push({
      level: 'ok',
      title: 'Fits the plot',
      detail:
        'Rooms fit each floor with room for walls and stairs, and coverage and FAR are within typical limits.',
    });
  }
  return checks;
}

// Rough site-time model for load-bearing/RCC frame homes. Phases are shown so
// the number is explainable, not a black box.
function buildTimeline(
  floorCount: number,
  builtUpSqft: number,
): PlannerFeasibility['timeline'] {
  const enclosedFloors = Math.max(1, floorCount);
  const phases = [
    { name: 'Approvals and site preparation', months: 1.5 },
    { name: 'Foundation and plinth', months: 1.5 },
    { name: 'Structure (RCC frame and slabs)', months: 1.5 * enclosedFloors },
    {
      name: 'Masonry, plumbing and electrical',
      months: Math.max(1.5, round(builtUpSqft / 1500, 1)),
    },
    {
      name: 'Finishing and handover',
      months: Math.max(2, round(builtUpSqft / 1200, 1)),
    },
  ].map((p) => ({ ...p, months: round(p.months, 1) }));
  return {
    months: Math.ceil(sum(phases.map((p) => p.months))),
    phases,
  };
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function round(value: number, digits = 0): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
