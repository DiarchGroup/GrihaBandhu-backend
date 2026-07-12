import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';
import { CreateDesignRevisionDto } from './dto/create-design-revision.dto';

const FREE_REVISION_LIMIT = 3;

@Injectable()
export class DesignsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectsService: ProjectsService,
    private readonly auditLogService: AuditLogService,
  ) {}

  async getDesignsForProject(projectId: string, organizationId: string) {
    await this.projectsService.findOneForOrganization(
      projectId,
      organizationId,
    );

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
    organizationId: string,
    dto: CreateDesignRevisionDto,
    actorUserId?: string,
  ) {
    await this.projectsService.findOneForOrganization(
      projectId,
      organizationId,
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
      organizationId,
      projectId,
      action: 'design_revision.create',
      resourceType: 'design_revisions',
      resourceId: revision.id,
      afterJson: revision,
    });

    return revision;
  }
}
