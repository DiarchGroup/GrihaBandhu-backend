import { Body, Controller, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DemoProjectsService } from './demo-projects.service';
import { SendDemoOtpDto } from './dto/send-demo-otp.dto';
import { VerifyDemoOtpDto } from './dto/verify-demo-otp.dto';

// No @RequireOrgPermission/@RequireProjectPermission on either route —
// same "just logged in" pattern as GET /auth/me and GET /organizations/me.
// A demo user has no org/project permissions yet; the global AuthGuard is
// the only gate.
@ApiTags('demo-projects')
@Controller('projects/demo')
export class DemoProjectsController {
  constructor(private readonly demoProjectsService: DemoProjectsService) {}

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('otp')
  @ApiOperation({
    summary: 'Send an OTP to verify a phone number for Demo Project onboarding',
  })
  sendOtp(
    @Body() dto: SendDemoOtpDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    return this.demoProjectsService.sendOtp(currentUser!.id, dto);
  }

  @Post('otp/verify')
  @ApiOperation({
    summary:
      'Verify the OTP, then create the Demo Project and assign CLIENT_HOMEOWNER',
  })
  verifyOtp(
    @Body() dto: VerifyDemoOtpDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    return this.demoProjectsService.verifyOtpAndCreateProject(
      currentUser!.id,
      dto,
    );
  }
}
