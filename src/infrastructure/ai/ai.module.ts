import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AI_PROVIDER } from './ai-provider.interface';
import { FloorPlanImageService } from './floor-plan-image.service';
import { LangchainAiProvider } from './langchain-ai.provider';
import { StubAiProvider } from './stub-ai.provider';

// Uses the real LangChain provider when OPENAI_API_KEY is configured, otherwise
// falls back to the stub so the app still boots (dev, CI, missing key).
@Global()
@Module({
  providers: [
    FloorPlanImageService,
    StubAiProvider,
    {
      provide: AI_PROVIDER,
      inject: [ConfigService, FloorPlanImageService],
      useFactory: (config: ConfigService, images: FloorPlanImageService) => {
        const apiKey = config.get<string>('openai.apiKey');
        if (!apiKey) {
          new Logger('AiModule').warn(
            'OPENAI_API_KEY not set — AI planner using StubAiProvider.',
          );
          return new StubAiProvider();
        }
        return new LangchainAiProvider(config, images);
      },
    },
  ],
  exports: [AI_PROVIDER],
})
export class AiModule {}
