import { Injectable } from '@nestjs/common';
import {
  PERMISSIONS,
  ROLES,
  ROLE_CATALOG,
} from '../../common/constants/permissions';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { isOrganizationAdmin, isPlatformAdmin } from './access-tier.util';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectRoleResolver } from './project-role-resolver.service';

const ALL_PERMISSIONS = Object.values(PERMISSIONS);
const ORG_ADMIN_PERMISSIONS =
  ROLE_CATALOG.find((role) => role.id === ROLES.ORG_ADMIN)?.permissions ?? [];

export interface EffectiveAccess {
  identity: {
    platformAdmin: boolean;
    organizationId?: string;
    orgRoles: string[];
  };
  project: {
    roles: { id: string; name: string }[];
  };
  permissions: string[];
}

@Injectable()
export class EffectiveAccessResolver {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectRoleResolver: ProjectRoleResolver,
  ) {}

  async hasProjectPermission(
    user: AuthenticatedUser,
    projectId: string,
    requiredPermissions: string[],
  ): Promise<boolean> {
    if (isPlatformAdmin(user)) {
      return true;
    }

    // Only fetch the project when the caller could plausibly be an org
    // admin — avoids a DB round trip for every non-admin request.
    if (user.orgPermissions.includes(PERMISSIONS.PROJECT_CREATE)) {
      const project = await this.prisma.projects.findUnique({
        where: { id: projectId },
        select: { organization_id: true },
      });
      if (isOrganizationAdmin(user, project?.organization_id)) {
        return true;
      }
    }

    const permissions = await this.projectRoleResolver.resolvePermissions(
      user.id,
      projectId,
    );
    return requiredPermissions.some((permission) =>
      permissions.includes(permission),
    );
  }

  async getEffectiveAccess(
    user: AuthenticatedUser,
    projectId: string,
  ): Promise<EffectiveAccess> {
    const [project, roles, projectPermissions] = await Promise.all([
      this.prisma.projects.findUnique({
        where: { id: projectId },
        select: { organization_id: true },
      }),
      this.projectRoleResolver.resolveRoles(user.id, projectId),
      this.projectRoleResolver.resolvePermissions(user.id, projectId),
    ]);

    const permissionIds = new Set(projectPermissions);
    if (isPlatformAdmin(user)) {
      ALL_PERMISSIONS.forEach((permission) => permissionIds.add(permission));
    } else if (isOrganizationAdmin(user, project?.organization_id)) {
      ORG_ADMIN_PERMISSIONS.forEach((permission) =>
        permissionIds.add(permission),
      );
    }

    return {
      identity: {
        platformAdmin: user.isPlatformAdmin,
        organizationId: user.organizationId,
        orgRoles: user.orgRoles,
      },
      project: { roles },
      permissions: Array.from(permissionIds),
    };
  }
}
