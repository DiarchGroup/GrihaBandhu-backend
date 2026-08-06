import type {
  DrawingType,
  PlannerGenerateResult,
} from '../../infrastructure/ai/ai-provider.interface';
import type { PlannerDrawing, PlannerPlan } from './planner-response.types';

// Mirrors app.setGlobalPrefix('api/v1') in src/main.ts. A config var for this
// would be ceremony; if the prefix moves, this comment is the pointer.
const API_PREFIX = '/api/v1';

// The persisted shape of a plan: text fields only. Drawings live in
// planner_images, so result_json must not carry them.
export type PersistablePlan = Omit<PlannerPlan, 'floorPlans'>;

// Row shape this mapper needs from planner_images. Declared structurally rather
// than importing the Prisma model so the mapper stays free of Prisma.
export interface PlannerImageRow {
  id: string;
  floor: string;
  drawing_type: string;
  content_type: string;
  bytes: number;
}

export function buildImageUrl(projectId: string, imageId: string): string {
  return `${API_PREFIX}/projects/${encodeURIComponent(
    projectId,
  )}/ai-planner/images/${encodeURIComponent(imageId)}`;
}

// Never throws: a malformed json column must degrade, not 500 a read.
export function safeParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export function toPersistablePlan(
  result: PlannerGenerateResult,
): PersistablePlan {
  return {
    summary: result.summary,
    rooms: result.rooms,
    extraInfo: result.extraInfo,
    estimatedCost: result.estimatedCost,
    vastuScore: result.vastuScore,
    nextStep: result.nextStep,
  };
}

export function toPlannerDrawings(
  projectId: string,
  rows: PlannerImageRow[],
): PlannerDrawing[] {
  return rows.map((row) => ({
    id: row.id,
    floor: row.floor,
    drawingType: row.drawing_type as DrawingType,
    url: buildImageUrl(projectId, row.id),
    contentType: row.content_type,
    bytes: row.bytes,
  }));
}

// Rebuilds a plan for a read. Drawings always come from `rows`; any floorPlans
// key inside result_json is ignored on purpose, because sessions written before
// drawings were persisted stored bodyless {floor, drawingType} stubs whose
// pixels never existed. Those load as an empty gallery rather than broken tiles.
export function toPlannerPlan(
  projectId: string,
  resultJson: string,
  rows: PlannerImageRow[],
): PlannerPlan | null {
  const parsed = safeParseJson(resultJson);
  if (parsed === null || typeof parsed !== 'object') return null;

  const raw = parsed as Record<string, unknown>;

  return {
    summary: asString(raw.summary),
    rooms: asRooms(raw.rooms),
    extraInfo: asString(raw.extraInfo),
    estimatedCost: asString(raw.estimatedCost),
    vastuScore: asString(raw.vastuScore),
    nextStep: asString(raw.nextStep),
    floorPlans: toPlannerDrawings(projectId, rows),
  };
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asRooms(value: unknown): PlannerPlan['rooms'] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (entry === null || typeof entry !== 'object') return [];
    const room = entry as Record<string, unknown>;
    return [
      {
        name: asString(room.name),
        size: asString(room.size),
        floor: asString(room.floor),
      },
    ];
  });
}
