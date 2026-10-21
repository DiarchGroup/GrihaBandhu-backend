export interface PlannerChatHistoryEntry {
  sender: 'user' | 'bot';
  message: string;
}

export interface PlannerPreferences {
  bhk: string;
  kitchen: string;
  specials: string[];
  features: string[];
  vastu: string;
  plotSize?: string;
  budget?: string;
  // Number of floors to design. Used only when floorSpecs is not given.
  // Defaults to 1 (ground floor) when omitted.
  floors?: number;
  // Explicit per-floor room assignment. When present it drives the design:
  // the agent places exactly the listed rooms on each named floor (e.g. a
  // swimming pool on the roof, a gym on the second floor). Overrides `floors`.
  floorSpecs?: FloorSpec[];
  // Drawing types to render per floor. Defaults to ['floor-plan'].
  drawingTypes?: DrawingType[];
}

export interface FloorSpec {
  // Floor name/label, e.g. "Ground floor", "Second floor", "Roof / terrace".
  floor: string;
  // Rooms/amenities to place on this floor.
  rooms: string[];
  notes?: string;
}

export type DrawingType =
  'floor-plan' | 'electrical' | 'plumbing' | 'vastu' | 'elevation';

export interface FloorPlanImage {
  // e.g. "Ground floor", "First floor".
  floor: string;
  drawingType: DrawingType;
  // Raw PNG as base64. Provider-internal only: AiPlannerService writes these
  // bytes to ObjectStorage and the HTTP layer returns URLs instead — see
  // PlannerDrawing in src/modules/ai-planner/planner-response.types.ts.
  imageBase64: string;
}

export interface PlannerGenerateResult {
  summary: string;
  rooms: Array<{ name: string; size: string; floor: string }>;
  extraInfo: string;
  estimatedCost: string;
  vastuScore: string;
  nextStep: string;
  // Every floor this plan covers, in order, whether or not its drawing rendered.
  // Without it a floor whose image failed is invisible: the customer asked for
  // two storeys, one came back, and nothing says the other is missing or offers
  // to redraw it.
  floors: string[];
  // Generated drawings, one per floor — fewer than `floors` when a render failed.
  // A missing provider rejects with 503 instead of returning a fabricated plan.
  floorPlans: FloorPlanImage[];
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');

export interface AiProvider {
  generatePlan(preferences: PlannerPreferences): Promise<PlannerGenerateResult>;
  chat(message: string, history: PlannerChatHistoryEntry[]): Promise<string>;
  // Renders ONE drawing for ONE floor, on demand, long after generatePlan ran.
  // `preferences` is the session's stored preferences: room placement is
  // re-derived from it rather than persisted, which is sound only because
  // allocateRoomsToFloors is deterministic — the same preferences always yield
  // the same rooms and layout lock the base plan was drawn from.
  //
  // `baseImageBase64` is the floor's stored floor-plan for overlay types, so
  // electrical/plumbing/vastu edit the real walls instead of inventing new ones.
  // Pass null for 'floor-plan' and 'elevation', which draw from text.
  generateDrawing(
    preferences: PlannerPreferences,
    floorLabel: string,
    drawingType: DrawingType,
    baseImageBase64: string | null,
  ): Promise<string>;
}
