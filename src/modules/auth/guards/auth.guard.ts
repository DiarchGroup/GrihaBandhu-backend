import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { WorkosService } from '../../../infrastructure/workos/workos.service';
import { AuthenticatedUser } from '../../../common/interfaces/authenticated-user.interface';
import { Role } from '../../../common/enums/role.enum';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly workos: WorkosService,
    private readonly configService: ConfigService,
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
    const sessionData = this.extractSessionCookie(request);
    if (!sessionData) {
      throw new UnauthorizedException('Missing session');
    }

    const session = this.workos.userManagement.loadSealedSession({
      sessionData,
      cookiePassword: this.configService.getOrThrow<string>(
        'workos.cookiePassword',
      ),
    });
    const result = await session.authenticate();
    if (!result.authenticated) {
      throw new UnauthorizedException(result.reason);
    }

    request['user'] = {
      id: result.user.id,
      email: result.user.email,
      roles: [Role.USER],
      organizationId: result.organizationId,
      orgRoles: result.roles ?? [],
      orgPermissions: result.permissions ?? [],
    } satisfies AuthenticatedUser;

    return true;
  }

  private extractSessionCookie(request: Request): string | undefined {
    const header = request.headers.cookie;
    if (!header) {
      return undefined;
    }
    for (const pair of header.split(';')) {
      const [name, ...rest] = pair.trim().split('=');
      if (name === 'wos_session') {
        return decodeURIComponent(rest.join('='));
      }
    }
    return undefined;
  }
}
