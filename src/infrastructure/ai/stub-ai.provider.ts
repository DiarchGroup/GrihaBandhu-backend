import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { AiProvider, PlannerGenerateResult } from './ai-provider.interface';

// Missing provider configuration is explicit and creates no follow-up promise.
@Injectable()
export class StubAiProvider implements AiProvider {
  generatePlan(): Promise<PlannerGenerateResult> {
    return Promise.reject(
      new ServiceUnavailableException(
        'AI planner is not configured. You can submit a consultation enquiry through Contact.',
      ),
    );
  }

  chat(): Promise<string> {
    return Promise.reject(
      new ServiceUnavailableException(
        'AI planner is not configured. You can submit a consultation enquiry through Contact.',
      ),
    );
  }

  generateDrawing(): Promise<string> {
    return Promise.reject(
      new ServiceUnavailableException('AI planner is not configured.'),
    );
  }
}
