import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import twilio from 'twilio';
import { OtpProvider, OtpSendResult } from './otp-provider.interface';

@Injectable()
export class TwilioVerifyOtpProvider implements OtpProvider {
  constructor(private readonly config: ConfigService) {}

  async send(phone: string): Promise<OtpSendResult> {
    const verification = await this.service().verifications.create({
      to: phone,
      channel: 'sms',
    });
    return { verificationId: verification.sid };
  }

  async verify(phone: string, code: string): Promise<boolean> {
    const verification = await this.service().verificationChecks.create({
      to: phone,
      code,
    });
    return verification.status === 'approved';
  }

  private service() {
    const accountSid = this.config.getOrThrow<string>('TWILIO_ACCOUNT_SID');
    const authToken = this.config.getOrThrow<string>('TWILIO_AUTH_TOKEN');
    const serviceSid = this.config.getOrThrow<string>(
      'TWILIO_VERIFY_SERVICE_SID',
    );
    return twilio(accountSid, authToken).verify.v2.services(serviceSid);
  }
}
