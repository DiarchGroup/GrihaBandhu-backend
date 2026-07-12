import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ProjectRoleResolver {
  constructor(private readonly prisma: PrismaService) {}

  async resolvePermissions(
    userId: string,
    projectId: string,
  ): Promise<string[]> {
    const assignments = await this.prisma.user_project_roles.findMany({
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
    });

    const permissionIds = new Set<string>();
    for (const assignment of assignments) {
      for (const rolePermission of assignment.roles.role_permissions) {
        permissionIds.add(rolePermission.permission_id);
      }
    }
    return Array.from(permissionIds);
  }
}
