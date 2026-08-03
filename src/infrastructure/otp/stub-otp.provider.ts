import { randomInt, randomUUID } from 'node:crypto';
import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OtpProvider, OtpSendResult } from './otp-provider.interface';

const CODE_TTL_MS = 10 * 60 * 1000;

interface PendingCode {
  code: string;
  expiresAt: Date;
}

// Placeholder implementation of OtpProvider — no SMS vendor is chosen yet.
// Generates a real code and logs it instead of sending it, so the
// orchestration above (DemoProjectsService) can be built and tested
// end-to-end today. Swap this for a real provider (Twilio, Vonage, ...) by
// providing a different class for the OTP_PROVIDER token in OtpModule;
// nothing above this layer needs to change. Refuses to run in production —
// a stub that silently "succeeds" without delivering a real SMS would be
// worse than a loud failure.
@Injectable()
export class StubOtpProvider implements OtpProvider {
  private readonly logger = new Logger(StubOtpProvider.name);
  private readonly pending = new Map<string, PendingCode>();

  constructor(private readonly config: ConfigService) {}

  async send(phone: string): Promise<OtpSendResult> {
    this.assertNotProduction();
    const verificationId = `otpstub_${randomUUID()}`;
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const expiresAt = new Date(Date.now() + CODE_TTL_MS);
    this.pending.set(verificationId, { code, expiresAt });
    this.logger.warn(
      `[dev-only] OTP for ${phone}: ${code} (verificationId=${verificationId}, expires ${expiresAt.toISOString()})`,
    );
    return Promise.resolve({ verificationId, expiresAt });
  }

  async verify(verificationId: string, code: string): Promise<boolean> {
    this.assertNotProduction();
    const entry = this.pending.get(verificationId);
    if (!entry) {
      return Promise.resolve(false);
    }
    if (entry.expiresAt < new Date()) {
      this.pending.delete(verificationId);
      return Promise.resolve(false);
    }
    const valid = entry.code === code;
    if (valid) {
      this.pending.delete(verificationId);
    }
    return Promise.resolve(valid);
  }

  private assertNotProduction(): void {
    if (this.config.get<string>('app.nodeEnv') === 'production') {
      throw new InternalServerErrorException(
        'StubOtpProvider cannot run in production — configure a real OtpProvider before this endpoint is used in production.',
      );
    }
  }
}
