import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrganizationMembershipService } from '../../infrastructure/authorization/organization-membership.service';
import { OTP_PROVIDER } from '../../infrastructure/otp/otp-provider.interface';
import type { OtpProvider } from '../../infrastructure/otp/otp-provider.interface';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';
import { SendDemoOtpDto } from './dto/send-demo-otp.dto';
import { VerifyDemoOtpDto } from './dto/verify-demo-otp.dto';

// Kept as a plain string, not a DB enum, on otp_verifications.purpose — see
// the comment on that model in schema.prisma.
const PURPOSE = 'demo_project_phone_verification';

@Injectable()
export class DemoProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(OTP_PROVIDER) private readonly otpProvider: OtpProvider,
    private readonly organizationMembership: OrganizationMembershipService,
    private readonly projectsService: ProjectsService,
  ) {}

  async sendOtp(
    userId: string,
    dto: SendDemoOtpDto,
  ): Promise<{ expiresInSeconds?: number }> {
    // Invalidate any earlier pending verification for this (user, phone) so
    // only the most recently sent code can ever be consumed.
    await this.prisma.otp_verifications.updateMany({
      where: {
        user_id: userId,
        phone: dto.phone,
        purpose: PURPOSE,
        consumed_at: null,
      },
      data: { consumed_at: new Date() },
    });

    const { verificationId, expiresAt } = await this.otpProvider.send(
      dto.phone,
    );

    await this.prisma.otp_verifications.create({
      data: {
        id: `otpv_${randomUUID()}`,
        user_id: userId,
        phone: dto.phone,
        purpose: PURPOSE,
        provider_verification_id: verificationId,
        project_name: dto.projectName,
        location: dto.location,
      },
    });

    return {
      expiresInSeconds: expiresAt
        ? Math.max(0, Math.round((expiresAt.getTime() - Date.now()) / 1000))
        : undefined,
    };
  }

  async verifyOtpAndCreateProject(
    userId: string,
    dto: VerifyDemoOtpDto,
  ): Promise<{ projectId: string }> {
    const pending = await this.prisma.otp_verifications.findFirst({
      where: { user_id: userId, phone: dto.phone, purpose: PURPOSE },
      orderBy: { created_at: 'desc' },
    });
    if (!pending || (pending.consumed_at && !pending.verified_at)) {
      throw new BadRequestException(
        'No pending verification for this phone number',
      );
    }

    if (
      pending.verified_at &&
      !pending.project_id &&
      Date.now() - pending.verified_at.getTime() > 30 * 60 * 1000
    ) {
      throw new BadRequestException(
        'Phone verification recovery expired; request a new code',
      );
    }

    // Successful provider verification grants this authenticated user/phone one
    // provisioning attempt. Persist it before external membership work so a
    // provider that consumes approved codes does not prevent safe recovery.
    if (!pending.verified_at) {
      const valid = await this.otpProvider.verify(
        pending.provider_verification_id,
        dto.code,
      );
      if (!valid)
        throw new BadRequestException('Invalid or expired verification code');
      const verified = await this.prisma.otp_verifications.updateMany({
        where: {
          id: pending.id,
          user_id: userId,
          consumed_at: null,
          verified_at: null,
        },
        data: { verified_at: new Date() },
      });
      if (verified.count === 0)
        throw new ConflictException(
          'This verification changed; retry to check its result',
        );
    }

    const organizationId = this.config.getOrThrow<string>(
      'workos.demoOrganizationId',
    );
    await this.organizationMembership.ensureActiveMembership(
      userId,
      organizationId,
    );

    // project_name/location are nullable on the model (shared with any
    // future purpose) but always set by sendOtp for this purpose.
    const project = await this.projectsService.createDemoProject(
      userId,
      organizationId,
      pending.project_name!,
      pending.location!,
      dto.phone,
      pending.id,
    );

    return { projectId: project.id };
  }
}
