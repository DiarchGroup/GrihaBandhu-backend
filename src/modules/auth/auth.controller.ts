import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { normalizeAuthMode } from './auth-mode';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { extractSessionCookie } from '../../common/utils/extract-session-cookie';
import { Public } from './decorators/public.decorator';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';
import { LogoutDto } from './dto/logout.dto';
import { RegisterDto } from './dto/register.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly usersService: UsersService,
  ) {}

  @Public()
  @Get('login')
  @ApiOperation({ summary: 'Redirect to the WorkOS-hosted login page' })
  login(@Query('mode') mode: string | undefined, @Res() res: Response) {
    const authMode = normalizeAuthMode(mode);
    res.redirect(302, this.authService.getAuthorizationUrl(authMode));
  }

  @Public()
  @Post('register')
  @ApiOperation({
    summary:
      'Unsupported direct registration (501); use GET /auth/login for hosted AuthKit registration',
    deprecated: true,
  })
  register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  // Not @Public() — the global AuthGuard already requires a valid session
  // and throws 401 before this ever runs, so currentUser is always set here.
  @Get('me')
  @ApiOperation({ summary: "Get the current authenticated user's profile" })
  me(@CurrentUser() currentUser?: AuthenticatedUser) {
    return this.authService.getCurrentUser(currentUser!);
  }

  @Patch('me/preferences')
  @ApiOperation({ summary: "Update the current user's preferences" })
  async updatePreferences(
    @Body() dto: UpdatePreferencesDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const updated = await this.usersService.updatePreferences(
      currentUser!.id,
      { skipLandingPage: dto.skipLandingPage },
      currentUser!.id,
    );
    return { skipLandingPage: Boolean(updated.skip_landing_page) };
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
