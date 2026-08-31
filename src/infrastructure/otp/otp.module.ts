import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import twilio from 'twilio';
import { OTP_PROVIDER } from './otp-provider.interface';
import { StubOtpProvider } from './stub-otp.provider';
import { TwilioOtpProvider } from './twilio-otp.provider';

const logger = new Logger('OtpModule');

// Binds OTP_PROVIDER ('stub' default, or 'twilio') to the active
// OtpProvider. Adding another vendor later is one more class + one more
// branch here — nothing else in the app changes.
@Global()
@Module({
  providers: [
    StubOtpProvider,
    {
      provide: OTP_PROVIDER,
      inject: [ConfigService, StubOtpProvider],
      useFactory: (config: ConfigService, stub: StubOtpProvider) => {
        const provider = config.get<string>('otp.provider');

        if (provider === 'twilio') {
          const accountSid = config.getOrThrow<string>('twilio.accountSid');
          const authToken = config.getOrThrow<string>('twilio.authToken');
          const verifyServiceSid = config.get<string>(
            'twilio.verifyServiceSid',
          );
          if (!verifyServiceSid) {
            throw new Error(
              'OTP_PROVIDER=twilio requires TWILIO_VERIFY_SERVICE_SID to be set.',
            );
          }
          logger.log('OTP_PROVIDER=twilio — using Twilio Verify provider.');
          return new TwilioOtpProvider(config, twilio(accountSid, authToken));
        }

        logger.warn(
          'No OTP provider configured — using StubOtpProvider (dev/testing only; refuses to run in production).',
        );
        return stub;
      },
    },
  ],
  exports: [OTP_PROVIDER],
})
export class OtpModule {}
