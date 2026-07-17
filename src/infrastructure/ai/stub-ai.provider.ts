import { Injectable } from '@nestjs/common';
import { AiProvider, PlannerGenerateResult } from './ai-provider.interface';

// Placeholder implementation of AiProvider. No external calls are made yet —
// this exists purely so the orchestration layer (controller/service) can be
// built and tested end-to-end today. Swap this for a real provider (OpenAI,
// Claude, the AI engineer's FastAPI service, etc.) by providing a different
// class for the AI_PROVIDER token in AiModule; nothing above this layer needs
// to change.
@Injectable()
export class StubAiProvider implements AiProvider {
  generatePlan(): Promise<PlannerGenerateResult> {
    return Promise.resolve({
      summary: 'Here is your AI home concept.',
      rooms: [{ name: 'Living room', size: '18x14 ft', floor: 'Ground floor' }],
      extraInfo: '',
      estimatedCost: 'Estimate pending architect review',
      vastuScore: 'Preliminary',
      nextStep: 'Assign an architect for refinement.',
      floorPlans: [],
    });
  }

  chat(): Promise<string> {
    return Promise.resolve(
      'Thanks for reaching out — an architect will review your message and follow up shortly.',
    );
  }
}
