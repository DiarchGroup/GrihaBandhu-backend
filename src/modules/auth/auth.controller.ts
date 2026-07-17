import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Redirect,
  Req,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { extractSessionCookie } from '../../common/utils/extract-session-cookie';
import { Public } from './decorators/public.decorator';
import { AuthService } from './auth.service';
import { LogoutDto } from './dto/logout.dto';
import { RegisterDto } from './dto/register.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Get('login')
  @Redirect()
  @ApiOperation({ summary: 'Redirect to the WorkOS-hosted login page' })
  login() {
    return { url: this.authService.getAuthorizationUrl() };
  }

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Register a new account' })
  register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  // Public and idempotent: a caller with no session or an already-expired
  // one should still succeed, not get a 401 from the global AuthGuard.
  @Public()
  @Post('logout')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Revoke the current WorkOS session and return the URL to finish logging out',
  })
  async logout(
    @Body() dto: LogoutDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const sessionData = extractSessionCookie(req);
    res.clearCookie('wos_session', { path: '/' });

    if (!sessionData) {
      return { url: null };
    }

    const url = await this.authService.logout(sessionData, dto.returnTo);
    return { url };
  }
}
