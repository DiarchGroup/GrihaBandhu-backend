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
        : await this.prisma.projects.findFirst({
            where: { id: projectId, organization_id: scope.organizationId },
          });
    if (!project) {
      throw new NotFoundException(`Project with id ${projectId} not found`);
    }
    return project;
  }
}
