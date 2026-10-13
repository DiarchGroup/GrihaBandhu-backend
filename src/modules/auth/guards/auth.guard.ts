import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import {
  AuthenticateWithSessionCookieFailureReason,
  CookieSession,
} from '@workos-inc/node';
import { Request, Response } from 'express';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { WorkosService } from '../../../infrastructure/workos/workos.service';
import { AuthenticatedUser } from '../../../common/interfaces/authenticated-user.interface';
import { Role } from '../../../common/enums/role.enum';
import { extractSessionCookie } from '../../../common/utils/extract-session-cookie';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

interface AuthenticatedSessionClaims {
  user: { id: string; email: string };
  organizationId?: string;
  roles?: string[];
  permissions?: string[];
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly workos: WorkosService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const sessionData = extractSessionCookie(request);
    if (!sessionData) {
      throw new UnauthorizedException('Missing session');
    }

    const cookiePassword = this.configService.getOrThrow<string>(
      'workos.cookiePassword',
    );
    const session = this.workos.userManagement.loadSealedSession({
      sessionData,
      cookiePassword,
    });

    let result: AuthenticatedSessionClaims;
    const initial = await session.authenticate();
    if (initial.authenticated) {
      result = initial;
    } else if (
      initial.reason === AuthenticateWithSessionCookieFailureReason.INVALID_JWT
    ) {
      // Access token expired but the session itself is still valid — refresh
      // it transparently instead of forcing the user through a full re-login.
      const refreshed = await this.tryRefresh(session, cookiePassword);
      if (!refreshed || !refreshed.authenticated) {
        throw new UnauthorizedException(refreshed?.reason ?? initial.reason);
      }
      if (!refreshed.sealedSession) {
        throw new UnauthorizedException(initial.reason);
      }

      const response = context.switchToHttp().getResponse<Response>();
      // Same cookie name/attributes as the login callback
      // (auth-callback.controller.ts) — keep both in sync if either changes.
      response.cookie('wos_session', refreshed.sealedSession, {
        httpOnly: true,
        secure: this.configService.get<string>('app.nodeEnv') === 'production',
        sameSite: 'lax',
        // Persistent, not a browser-session cookie: a returning visitor stays signed in.
        maxAge: 30 * 24 * 60 * 60 * 1000,
        path: '/',
      });
      result = refreshed;
    } else {
      throw new UnauthorizedException(initial.reason);
    }

    const platformAdmin = await this.prisma.platform_admins.findFirst({
      where: { user_id: result.user.id, revoked_at: null },
    });

    request['user'] = {
      id: result.user.id,
      email: result.user.email,
      roles: [Role.USER],
      organizationId: result.organizationId,
      orgRoles: result.roles ?? [],
      orgPermissions: result.permissions ?? [],
      isPlatformAdmin: !!platformAdmin,
    } satisfies AuthenticatedUser;

    return true;
  }

  private async tryRefresh(session: CookieSession, cookiePassword: string) {
    try {
      return await session.refresh({ cookiePassword });
    } catch {
      return undefined;
    }
  }
}
