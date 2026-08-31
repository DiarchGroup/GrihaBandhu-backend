import { Injectable, NotFoundException } from '@nestjs/common';
import { projects } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessScope } from './project-access-scope';

@Injectable()
export class ProjectAccessResolver {
  constructor(private readonly prisma: PrismaService) {}

  async getAccessibleProject(
    projectId: string,
    scope: ProjectAccessScope,
  ): Promise<projects> {
    const project =
      scope.type === 'ALL'
        ? await this.prisma.projects.findUnique({ where: { id: projectId } })
        : scope.type === 'ORGANIZATION'
          ? await this.prisma.projects.findFirst({
              where: { id: projectId, organization_id: scope.organizationId },
            })
          : await this.prisma.projects.findFirst({
              where: { id: projectId, ...membershipClause(scope.userId) },
            });

    if (!project) {
      // Same 404 for "missing" and "not yours" so project ids stay unenumerable.
      throw new NotFoundException(`Project with id ${projectId} not found`);
    }
    return project;
  }
}

function membershipClause(userId: string) {
  return {
    user_project_roles: {
      some: { user_id: userId, revoked_at: null },
    },
  };
}
