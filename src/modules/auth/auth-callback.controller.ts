import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { extractAuthModeFromState, resolveFrontendUrl } from './auth-mode';
import { Public } from './decorators/public.decorator';
import { AuthService } from './auth.service';

@ApiExcludeController()
@Controller()
export class AuthCallbackController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  @Public()
  @Get('callback')
  async callback(
    @Query('code') code: string,
    @Query('state') state: string | undefined,
    @Res() res: Response,
  ) {
    const { sealedSession } = await this.authService.handleCallback(code);

    res.cookie('wos_session', sealedSession, {
      httpOnly: true,
      secure: this.configService.get<string>('app.nodeEnv') === 'production',
      sameSite: 'lax',
      // Persistent, not a browser-session cookie: a returning visitor stays signed in.
      maxAge: 30 * 24 * 60 * 60 * 1000,
      path: '/',
    });

    const signingSecret = this.configService.getOrThrow<string>(
      'workos.cookiePassword',
    );
    const authMode = extractAuthModeFromState(state, signingSecret);
    if (!authMode) {
      throw new BadRequestException('Invalid OAuth state');
    }

    const frontendUrls =
      this.configService.get<string[]>('app.frontendUrls') ?? [];
    const frontendUrl = resolveFrontendUrl(frontendUrls, authMode);

    // This whole flow is a real browser navigation, start to finish (WorkOS
    // redirects the browser here directly) — so the response has to be
    // another redirect, sending the user on to the actual app. Returning
    // JSON here would just leave the browser sitting on raw data instead of
    // landing anywhere useful.
    res.redirect(302, frontendUrl ?? '/');
  }
}
