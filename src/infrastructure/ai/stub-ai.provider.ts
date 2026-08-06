import { Injectable, ServiceUnavailableException } from '@nestjs/common';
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
      floors: ['Ground floor'],
      floorPlans: [],
    });
  }

  chat(): Promise<string> {
    return Promise.resolve(
      'Thanks for reaching out — an architect will review your message and follow up shortly.',
    );
  }

  // No pixels without a real provider. Rejecting rather than returning an empty
  // string keeps the caller from writing a 0-byte PNG and listing it as a
  // drawing — generatePlan's empty floorPlans is the honest equivalent.
  generateDrawing(): Promise<string> {
    return Promise.reject(
      new ServiceUnavailableException('AI planner is not configured.'),
    );
  }
}
