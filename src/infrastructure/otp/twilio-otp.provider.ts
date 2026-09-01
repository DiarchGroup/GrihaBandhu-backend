import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Twilio } from 'twilio';
import { OtpProvider, OtpSendResult } from './otp-provider.interface';

function describeTwilioError(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const { code, message } = error as { code?: unknown; message?: unknown };
    const detail =
      typeof message === 'string' ? message : JSON.stringify(error);
    return `Twilio error ${String(code)}: ${detail}`;
  }
  return String(error);
}

@Injectable()
export class TwilioOtpProvider implements OtpProvider {
  private readonly logger = new Logger(TwilioOtpProvider.name);

  constructor(
    private readonly config: ConfigService,
    private readonly client: Twilio,
  ) {}

  async send(phone: string): Promise<OtpSendResult> {
    const verifyServiceSid = this.config.get<string>('twilio.verifyServiceSid');
    if (!verifyServiceSid) {
      const message = 'Twilio Verify service SID is not configured.';
      this.logger.error(message);
      throw new Error(message);
    }

    try {
      const verification = await this.client.verify.v2
        .services(verifyServiceSid)
        .verifications.create({
          to: phone,
          channel: 'sms',
        });

      const verificationId =
        typeof verification?.sid === 'string' ? verification.sid : '';
      if (!verificationId) {
        throw new Error('Twilio Verify did not return a verification SID.');
      }

      this.logger.log(
        `Sent OTP via Twilio Verify (verificationSid=${verificationId}, status=${verification?.status ?? 'unknown'})`,
      );
      return { verificationId };
    } catch (error) {
      this.logger.error(
        `Twilio Verify send failed: ${describeTwilioError(error)}`,
      );
      throw error;
    }
  }

  async verify(verificationId: string, code: string): Promise<boolean> {
    const verifyServiceSid = this.config.get<string>('twilio.verifyServiceSid');
    if (!verifyServiceSid) {
      this.logger.error('Twilio Verify service SID is not configured.');
      return false;
    }

    try {
      const result = await this.client.verify.v2
        .services(verifyServiceSid)
        .verificationChecks.create({
          verificationSid: verificationId,
          code,
        });

      return Boolean(result?.valid);
    } catch (error) {
      this.logger.error(
        `Twilio Verify check failed for verificationSid=${verificationId}: ${describeTwilioError(error)}`,
      );
      return false;
    }
  }
}
