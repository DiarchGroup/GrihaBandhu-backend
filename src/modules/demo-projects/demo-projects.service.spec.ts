import { BadRequestException, ConflictException } from '@nestjs/common';
import { DemoProjectsService } from './demo-projects.service';
import { SendDemoOtpDto } from './dto/send-demo-otp.dto';
import { VerifyDemoOtpDto } from './dto/verify-demo-otp.dto';

const PURPOSE = 'demo_project_phone_verification';

// expect.objectContaining() is typed `any` in @types/jest — this keeps its
// result concretely typed so partial-match assertions below don't trip
// @typescript-eslint/no-unsafe-assignment.
function partial<T extends object>(sample: Partial<T>): T {
  return expect.objectContaining(sample) as T;
}

function buildService(
  overrides: {
    findFirst?: jest.Mock;
    updateMany?: jest.Mock;
    verify?: jest.Mock;
  } = {},
) {
  const otpVerifications = {
    updateMany: overrides.updateMany ?? jest.fn(() => ({ count: 1 })),
    create: jest.fn(() => undefined),
    findFirst:
      overrides.findFirst ??
      jest.fn(() => ({
        id: 'otpv_1',
        provider_verification_id: 'v1',
        project_name: 'My Dream Home',
        location: 'Pune',
      })),
  };
  const prisma = { otp_verifications: otpVerifications };
  const config = { getOrThrow: jest.fn(() => 'org_demo') };
  const otpProvider = {
    send: jest.fn(() => ({
      verificationId: 'v1',
      expiresAt: new Date(Date.now() + 600_000),
    })),
    verify: overrides.verify ?? jest.fn(() => true),
  };
  const organizationMembership = {
    ensureActiveMembership: jest.fn(() => undefined),
  };
  const projectsService = {
    createDemoProject: jest.fn(() => ({ id: 'project_1' })),
  };
  const service = new DemoProjectsService(
    prisma as never,
    config as never,
    otpProvider as never,
    organizationMembership as never,
    projectsService as never,
  );
  return {
    service,
    otpVerifications,
    otpProvider,
    organizationMembership,
    projectsService,
  };
}

describe('DemoProjectsService.sendOtp', () => {
  it('invalidates any earlier pending row, sends via the provider, and stores the new one', async () => {
    const { service, otpVerifications, otpProvider } = buildService();
    const dto: SendDemoOtpDto = {
      phone: '+919876543210',
      projectName: 'My Dream Home',
      location: 'Pune',
    };

    const result = await service.sendOtp('user_1', dto);

    expect(otpVerifications.updateMany).toHaveBeenCalledWith({
      where: {
        user_id: 'user_1',
        phone: '+919876543210',
        purpose: PURPOSE,
        consumed_at: null,
      },
      data: { consumed_at: expect.any(Date) as Date },
    });
    expect(otpProvider.send).toHaveBeenCalledWith('+919876543210');
    expect(otpVerifications.create).toHaveBeenCalledWith({
      data: partial({
        user_id: 'user_1',
        phone: '+919876543210',
        purpose: PURPOSE,
        provider_verification_id: 'v1',
        project_name: 'My Dream Home',
        location: 'Pune',
      }),
    });
    expect(result.expiresInSeconds).toBeGreaterThan(0);
  });
});

describe('DemoProjectsService.verifyOtpAndCreateProject', () => {
  const dto: VerifyDemoOtpDto = { phone: '+919876543210', code: '123456' };

  it('throws BadRequestException when there is no pending verification', async () => {
    const { service } = buildService({ findFirst: jest.fn(() => null) });

    await expect(
      service.verifyOtpAndCreateProject('user_1', dto),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws BadRequestException on a wrong code and never claims the row', async () => {
    const { service, otpVerifications, projectsService } = buildService({
      verify: jest.fn(() => false),
    });

    await expect(
      service.verifyOtpAndCreateProject('user_1', dto),
    ).rejects.toThrow(BadRequestException);
    expect(otpVerifications.updateMany).not.toHaveBeenCalled();
    expect(projectsService.createDemoProject).not.toHaveBeenCalled();
  });

  it('throws ConflictException when a concurrent request already claimed the row', async () => {
    const { service, projectsService } = buildService({
      updateMany: jest.fn(() => ({ count: 0 })),
    });

    await expect(
      service.verifyOtpAndCreateProject('user_1', dto),
    ).rejects.toThrow(ConflictException);
    expect(projectsService.createDemoProject).not.toHaveBeenCalled();
  });

  it('ensures WorkOS membership and creates the project on a valid, unclaimed code', async () => {
    const { service, organizationMembership, projectsService } = buildService();

    const result = await service.verifyOtpAndCreateProject('user_1', dto);

    expect(organizationMembership.ensureActiveMembership).toHaveBeenCalledWith(
      'user_1',
      'org_demo',
    );
    expect(projectsService.createDemoProject).toHaveBeenCalledWith(
      'user_1',
      'org_demo',
      'My Dream Home',
      'Pune',
      '+919876543210',
    );
    expect(result).toEqual({ projectId: 'project_1' });
  });
});
