import { Global, Module } from '@nestjs/common';
import { AI_PROVIDER } from './ai-provider.interface';
import { StubAiProvider } from './stub-ai.provider';

@Global()
@Module({
  providers: [{ provide: AI_PROVIDER, useClass: StubAiProvider }],
  exports: [AI_PROVIDER],
})
export class AiModule {}
