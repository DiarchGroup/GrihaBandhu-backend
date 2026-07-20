import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { PLATFORM_ADMIN_KEY } from '../decorators/platform-admin.decorator';
import { AuthenticatedUser } from '../interfaces/authenticated-user.interface';

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiresPlatformAdmin = this.reflector.getAllAndOverride<boolean>(
      PLATFORM_ADMIN_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiresPlatformAdmin) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const user = request['user'] as AuthenticatedUser | undefined;
    if (!user) {
      throw new ForbiddenException('No authenticated user on request');
    }
    if (!user.isPlatformAdmin) {
      throw new ForbiddenException('Requires platform admin access');
    }

    return true;
  }
}
