import { Injectable } from '@nestjs/common';
import {
  OverrideEffect,
  OverrideResourceType,
} from '../../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ProjectRoleResolver {
  constructor(private readonly prisma: PrismaService) {}

  async resolveRoles(
    userId: string,
    projectId: string,
  ): Promise<{ id: string; name: string }[]> {
    const assignments = await this.prisma.user_project_roles.findMany({
      where: { user_id: userId, project_id: projectId, revoked_at: null },
      select: { roles: { select: { id: true, name: true } } },
    });

    return assignments.map((assignment) => assignment.roles);
  }

  async resolvePermissions(
    userId: string,
    projectId: string,
  ): Promise<string[]> {
    const [assignments, overrides] = await Promise.all([
      this.prisma.user_project_roles.findMany({
        where: { user_id: userId, project_id: projectId, revoked_at: null },
        select: {
          roles: {
            select: {
              role_permissions: {
                select: { permission_id: true },
              },
            },
          },
        },
      }),
      this.prisma.permission_overrides.findMany({
        where: {
          user_id: userId,
          resource_type: OverrideResourceType.PROJECT,
          resource_id: projectId,
          OR: [{ expires_at: null }, { expires_at: { gt: new Date() } }],
        },
        select: { permission_id: true, effect: true },
      }),
    ]);

    const permissionIds = new Set<string>();
    for (const assignment of assignments) {
      for (const rolePermission of assignment.roles.role_permissions) {
        permissionIds.add(rolePermission.permission_id);
      }
    }

    // Precedence: DENY override > role grant > GRANT override. GRANT overrides
    // are applied on top of role grants, then any DENY override is removed
    // last, regardless of whether the permission came from a role or a GRANT.
    for (const override of overrides) {
      if (override.effect === OverrideEffect.GRANT) {
        permissionIds.add(override.permission_id);
      }
    }
    for (const override of overrides) {
      if (override.effect === OverrideEffect.DENY) {
        permissionIds.delete(override.permission_id);
      }
    }

    return Array.from(permissionIds);
  }
}
