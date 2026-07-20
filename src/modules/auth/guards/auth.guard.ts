import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { WorkosService } from '../../../infrastructure/workos/workos.service';
import { AuthenticatedUser } from '../../../common/interfaces/authenticated-user.interface';
import { Role } from '../../../common/enums/role.enum';
import { extractSessionCookie } from '../../../common/utils/extract-session-cookie';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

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
}
