import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { ORG_PERMISSIONS_KEY } from '../decorators/org-permissions.decorator';
import { AuthenticatedUser } from '../interfaces/authenticated-user.interface';

@Injectable()
export class OrganizationRbacGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      ORG_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const user = request['user'] as AuthenticatedUser | undefined;
    if (!user) {
      throw new ForbiddenException('No authenticated user on request');
    }
    // Platform admins bypass tenant-scoped org RBAC entirely.
    if (user.isPlatformAdmin) {
      return true;
    }
    // Organization validation must happen before the permission check itself.
    if (!user.organizationId) {
      throw new ForbiddenException('No organization context on this request');
    }

    // If the route targets a specific :organizationId, it must match the
    // caller's own session organization — otherwise a permission held in the
    // caller's org (e.g. invitations:send) could be used to act on a
    // different tenant entirely.
    const routeOrganizationId = request.params?.organizationId;
    if (routeOrganizationId && routeOrganizationId !== user.organizationId) {
      throw new ForbiddenException(
        'Cannot act on a different organization than your own',
      );
    }

    const hasPermission = requiredPermissions.some(
      (permission) =>
        user.orgPermissions.includes(permission) ||
        user.orgRoles.includes(permission),
    );
    if (!hasPermission) {
      throw new ForbiddenException(
        `Requires one of organization permissions/roles: ${requiredPermissions.join(', ')}`,
      );
    }

    return true;
  }
}
