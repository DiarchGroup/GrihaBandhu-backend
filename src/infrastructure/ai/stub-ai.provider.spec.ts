import { ServiceUnavailableException } from '@nestjs/common';
import { StubAiProvider } from './stub-ai.provider';

describe('unconfigured AI provider', () => {
  it('does not promise generated plans or architect follow-up', async () => {
    const provider = new StubAiProvider();
    await expect(provider.generatePlan()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(provider.chat()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(provider.generateDrawing()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
