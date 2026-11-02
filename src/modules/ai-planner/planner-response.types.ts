import type { DrawingType } from '../../infrastructure/ai/ai-provider.interface';

// One persisted drawing, referenced by URL. Never carries pixels — the base64
// that the AI provider produces is written to ObjectStorage and served by
// GET /projects/:projectId/ai-planner/images/:imageId instead.
export interface PlannerDrawing {
  // Opaque id, e.g. "plimg_9f2c…". Stable across storage backends.
  id: string;
  floor: string;
  drawingType: DrawingType;
  // Path relative to the API host, so no public-base-URL config is needed and
  // a frontend proxy can rewrite it freely.
  url: string;
  contentType: string;
  bytes: number;
}

// The plan as returned over HTTP: the same text fields as
// PlannerGenerateResult, with drawings swapped for URL references.
export interface PlannerPlan {
  summary: string;
  rooms: Array<{ name: string; size: string; floor: string }>;
  extraInfo: string;
  estimatedCost: string;
  vastuScore: string;
  nextStep: string;
  // Every floor the plan covers, in order. Compare against floorPlans to find a
  // floor whose drawing is missing — the client offers to render just that one.
  floors: string[];
  // Empty when the stub provider is active, when the agent produced no
  // drawings, or for sessions created before drawings were persisted.
  floorPlans: PlannerDrawing[];
}

export interface PlannerMessage {
  id: string;
  sender: 'user' | 'bot';
  message: string;
  createdAt: string;
}

export interface PlannerSessionSummary {
  id: string;
  createdAt: string;
  // result_json.summary, or '' when unparseable.
  summary: string;
  // false for ad-hoc chat sessions, which store preferences_json === '{}'.
  hasPlan: boolean;
  drawingCount: number;
  messageCount: number;
}

export interface PlannerSessionDetail {
  id: string;
  projectId: string;
  createdAt: string;
  preferences: unknown;
  plan: PlannerPlan | null;
  messages: PlannerMessage[];
  messageWindow: { limit: number; hasEarlier: boolean };
}

export interface PlannerChatResponse {
  sessionId: string;
  reply: string;
}

export interface PlannerGenerateResponse {
  sessionId: string;
  result: PlannerPlan;
}

export interface PlannerSessionListResponse {
  sessions: PlannerSessionSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface FeasibilityRoom {
  name: string;
  // null when the plan's size text could not be read ("spacious", "TBD").
  widthFt: number | null;
  depthFt: number | null;
  areaSqft: number | null;
  // Pools, terraces, decks and similar: shown in 3D but not built-up area.
  openAir: boolean;
}

export interface FeasibilityCheck {
  level: 'ok' | 'warn' | 'risk';
  title: string;
  detail: string;
}

export interface PlannerFeasibility {
  sessionId: string;
  plot: {
    widthFt: number;
    depthFt: number;
    areaSqft: number;
    assumed: boolean;
  };
  floors: Array<{
    floor: string;
    rooms: FeasibilityRoom[];
    carpetAreaSqft: number;
    builtUpAreaSqft: number;
    openAreaSqft: number;
  }>;
  totals: { carpetAreaSqft: number; builtUpAreaSqft: number };
  groundCoveragePct: number;
  far: number;
  limits: {
    maxGroundCoveragePct: number;
    maxFar: number;
    basis: 'indicative';
  };
  timeline: { months: number; phases: Array<{ name: string; months: number }> };
  checks: FeasibilityCheck[];
  verdict: 'feasible' | 'review' | 'not-feasible';
  disclaimer: string;
}
