import { Global, Logger, Module } from '@nestjs/common';
import { OTP_PROVIDER } from './otp-provider.interface';
import { StubOtpProvider } from './stub-otp.provider';

// No SMS vendor is chosen yet, so this always binds StubOtpProvider today.
// When one is picked, add an env-gated branch here exactly like AiModule
// does for OPENAI_API_KEY (src/infrastructure/ai/ai.module.ts) — nothing
// outside this module needs to change.
@Global()
@Module({
  providers: [
    StubOtpProvider,
    {
      provide: OTP_PROVIDER,
      inject: [StubOtpProvider],
      useFactory: (stub: StubOtpProvider) => {
        new Logger('OtpModule').warn(
          'No OTP provider configured — using StubOtpProvider (dev/testing only; refuses to run in production).',
        );
        return stub;
      },
    },
  ],
  exports: [OTP_PROVIDER],
})
export class OtpModule {}
