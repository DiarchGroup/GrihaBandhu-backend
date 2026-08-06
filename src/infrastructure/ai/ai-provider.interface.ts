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
  // Generated drawings, one entry per floor × drawing type. Empty when the
  // stub provider is active (no OPENAI_API_KEY configured).
  floorPlans: FloorPlanImage[];
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');

export interface AiProvider {
  generatePlan(preferences: PlannerPreferences): Promise<PlannerGenerateResult>;
  chat(message: string, history: PlannerChatHistoryEntry[]): Promise<string>;
}
