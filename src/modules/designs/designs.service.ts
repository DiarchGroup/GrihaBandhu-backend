import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateDesignRevisionDto } from './dto/create-design-revision.dto';

const FREE_REVISION_LIMIT = 3;

@Injectable()
export class DesignsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly auditLogService: AuditLogService,
  ) {}

  async getDesignsForProject(projectId: string, scope: ProjectAccessScope) {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    const [documents, used] = await Promise.all([
      this.prisma.design_documents.findMany({
        where: { project_id: projectId },
        orderBy: { sort_order: 'asc' },
      }),
      this.prisma.design_revisions.count({
        where: { project_id: projectId },
      }),
    ]);

    return {
      documents,
      revisionQuota: {
        freeLimit: FREE_REVISION_LIMIT,
        used,
        remaining: Math.max(FREE_REVISION_LIMIT - used, 0),
      },
    };
  }

  async createRevision(
    projectId: string,
    scope: ProjectAccessScope,
    dto: CreateDesignRevisionDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    const used = await this.prisma.design_revisions.count({
      where: { project_id: projectId },
    });
    if (used >= FREE_REVISION_LIMIT) {
      throw new BadRequestException(
        `Free revision limit of ${FREE_REVISION_LIMIT} reached for this project`,
      );
    }

    const revision = await this.prisma.design_revisions.create({
      data: {
        id: `revision_${randomUUID()}`,
        project_id: projectId,
        drawing_type: dto.drawingType,
        details: dto.details,
        status: 'Submitted',
        created_at: new Date().toISOString(),
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'design_revision.create',
      resourceType: 'design_revisions',
      resourceId: revision.id,
      afterJson: revision,
    });

    return revision;
  }
}
