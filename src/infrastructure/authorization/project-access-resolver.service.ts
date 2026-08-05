import { Injectable, NotFoundException } from '@nestjs/common';
import { projects, Prisma } from '../../generated/prisma/client';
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
        : await this.prisma.projects.findFirst({
            where: {
              id: projectId,
              OR: accessOrClauses(scope),
            },
          });

    if (!project) {
      // Same 404 for "missing" and "not yours" so project ids stay unenumerable.
      throw new NotFoundException(`Project with id ${projectId} not found`);
    }
    return project;
  }
}

function accessOrClauses(
  scope: Extract<ProjectAccessScope, { type: 'ORGANIZATION' | 'MEMBER' }>,
): Prisma.projectsWhereInput[] {
  if (scope.type === 'MEMBER') {
    return [membershipClause(scope.userId)];
  }

  const clauses: Prisma.projectsWhereInput[] = [
    { organization_id: scope.organizationId },
  ];
  if (scope.userId) {
    clauses.push(membershipClause(scope.userId));
  }
  return clauses;
}

function membershipClause(userId: string): Prisma.projectsWhereInput {
  return {
    user_project_roles: {
      some: { user_id: userId, revoked_at: null },
    },
  };
}
