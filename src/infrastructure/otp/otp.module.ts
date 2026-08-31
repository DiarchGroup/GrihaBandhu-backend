import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OTP_PROVIDER } from './otp-provider.interface';
import { StubOtpProvider } from './stub-otp.provider';
import { TwilioVerifyOtpProvider } from './twilio-verify-otp.provider';

@Global()
@Module({
  providers: [
    StubOtpProvider,
    TwilioVerifyOtpProvider,
    {
      provide: OTP_PROVIDER,
      inject: [ConfigService, StubOtpProvider, TwilioVerifyOtpProvider],
      useFactory: (
        config: ConfigService,
        stub: StubOtpProvider,
        twilioVerify: TwilioVerifyOtpProvider,
      ) => {
        const values = [
          config.get<string>('TWILIO_ACCOUNT_SID'),
          config.get<string>('TWILIO_AUTH_TOKEN'),
          config.get<string>('TWILIO_VERIFY_SERVICE_SID'),
        ];
        const configured = values.every(Boolean);
        if (values.some(Boolean) && !configured) {
          throw new Error(
            'TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_VERIFY_SERVICE_SID must be set together.',
          );
        }
        if (configured) {
          new Logger('OtpModule').log('Twilio Verify SMS provider enabled.');
          return twilioVerify;
        }
        if (config.get<string>('app.nodeEnv') === 'production') {
          throw new Error(
            'Twilio Verify must be configured in production; the development OTP stub is disabled.',
          );
        }
        new Logger('OtpModule').warn(
          'No Twilio Verify configuration — using StubOtpProvider (development/testing only).',
        );
        return stub;
      },
    },
  ],
  exports: [OTP_PROVIDER],
})
export class OtpModule {}
