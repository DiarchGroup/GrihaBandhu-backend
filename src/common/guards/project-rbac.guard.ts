import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { PERMISSIONS } from '../constants/permissions';
import { ProjectRoleResolver } from '../../infrastructure/authorization/project-role-resolver.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { PROJECT_PERMISSIONS_KEY } from '../decorators/project-permissions.decorator';
import { AuthenticatedUser } from '../interfaces/authenticated-user.interface';

@Injectable()
export class ProjectRbacGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly projectRoleResolver: ProjectRoleResolver,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PROJECT_PERMISSIONS_KEY,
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
    // Platform admins bypass tenant-scoped project RBAC entirely.
    if (user.isPlatformAdmin) {
      return true;
    }

    const projectId = request.params?.projectId;
    if (!projectId || Array.isArray(projectId)) {
      throw new ForbiddenException('No project context on this request');
    }

    // Organization Admins (identified by the same project:create permission
    // that gates project creation) can open every project in their own
    // organization without needing an explicit user_project_roles row.
    if (user.orgPermissions.includes(PERMISSIONS.PROJECT_CREATE)) {
      const project = await this.prisma.projects.findUnique({
        where: { id: projectId },
        select: { organization_id: true },
      });
      if (project && project.organization_id === user.organizationId) {
        return true;
      }
    }

    const permissions = await this.projectRoleResolver.resolvePermissions(
      user.id,
      projectId,
    );
    const hasPermission = requiredPermissions.some((permission) =>
      permissions.includes(permission),
    );
    if (!hasPermission) {
      throw new ForbiddenException(
        `Requires one of project permissions: ${requiredPermissions.join(', ')}`,
      );
    }

    return true;
  }
}
