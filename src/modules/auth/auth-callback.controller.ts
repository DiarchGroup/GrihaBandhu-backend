import { Controller, Get, Query, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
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
  async callback(@Query('code') code: string, @Res() res: Response) {
    const { sealedSession } = await this.authService.handleCallback(code);

    res.cookie('wos_session', sealedSession, {
      httpOnly: true,
      secure: this.configService.get<string>('app.nodeEnv') === 'production',
      sameSite: 'lax',
      path: '/',
    });

    // This whole flow is a real browser navigation, start to finish (WorkOS
    // redirects the browser here directly) — so the response has to be
    // another redirect, sending the user on to the actual app. Returning
    // JSON here would just leave the browser sitting on raw data instead of
    // landing anywhere useful.
    const [frontendUrl] = this.configService.get<string[]>(
      'app.frontendUrls',
      [],
    );
    res.redirect(302, frontendUrl ?? '/');
  }
}
