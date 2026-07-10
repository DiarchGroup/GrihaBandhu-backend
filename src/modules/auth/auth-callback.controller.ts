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
  async callback(
    @Query('code') code: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { sealedSession, user } = await this.authService.handleCallback(code);

    res.cookie('wos_session', sealedSession, {
      httpOnly: true,
      secure: this.configService.get<string>('app.nodeEnv') === 'production',
      sameSite: 'lax',
      path: '/',
    });

    return { id: user.id, email: user.email, name: user.name };
  }
}
