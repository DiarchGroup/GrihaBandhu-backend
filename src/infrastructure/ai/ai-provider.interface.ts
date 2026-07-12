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
}

export interface PlannerGenerateResult {
  summary: string;
  rooms: Array<{ name: string; size: string }>;
  extraInfo: string;
  estimatedCost: string;
  vastuScore: string;
  nextStep: string;
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');

export interface AiProvider {
  generatePlan(preferences: PlannerPreferences): Promise<PlannerGenerateResult>;
  chat(message: string, history: PlannerChatHistoryEntry[]): Promise<string>;
}
