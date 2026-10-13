import { randomUUID } from 'node:crypto';
import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { milestones } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

import { CreateMilestonesDto } from './dto/create-milestones.dto';
import { UpdateMilestonesDto } from './dto/update-milestones.dto';

@Injectable()
export class MilestonesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly auditLogService: AuditLogService,
  ) {}

  async findByProject(
    projectId: string,
    scope: ProjectAccessScope,
  ): Promise<milestones[]> {
    await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    return this.prisma.milestones.findMany({
      where: {
        project_id: projectId,
      },
      orderBy: {
        sort_order: 'asc',
      },
    });
  }

  async findOne(
    projectId: string,
    milestoneId: string,
    scope: ProjectAccessScope,
  ): Promise<milestones> {
    await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    return this.getOwnedOrThrow(projectId, milestoneId);
  }

  async create(
    projectId: string,
    scope: ProjectAccessScope,
    dto: CreateMilestonesDto,
    actorUserId?: string,
  ): Promise<milestones> {
    const project =
      await this.projectAccessResolver.getAccessibleProject(
        projectId,
        scope,
      );

    const created = await this.prisma.milestones.create({
      data: {
        id: `milestone_${randomUUID()}`,
        project_id: projectId,
        title: dto.title,
        date_label: dto.date_label,
        status: dto.status,
        sort_order: dto.sort_order,
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'milestone.create',
      resourceType: 'milestones',
      resourceId: created.id,
      afterJson: created,
    });

    return created;
  }

  async update(
    projectId: string,
    milestoneId: string,
    scope: ProjectAccessScope,
    dto: UpdateMilestonesDto,
    actorUserId?: string,
  ): Promise<milestones> {
    const project =
      await this.projectAccessResolver.getAccessibleProject(
        projectId,
        scope,
      );

    const before = await this.getOwnedOrThrow(
      projectId,
      milestoneId,
    );

    const updated = await this.prisma.milestones.update({
      where: {
        id: before.id,
      },
      data: {
        ...(dto.title !== undefined && {
          title: dto.title,
        }),
        ...(dto.date_label !== undefined && {
          date_label: dto.date_label,
        }),
        ...(dto.status !== undefined && {
          status: dto.status,
        }),
        ...(dto.sort_order !== undefined && {
          sort_order: dto.sort_order,
        }),
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'milestone.update',
      resourceType: 'milestones',
      resourceId: updated.id,
      beforeJson: before,
      afterJson: updated,
    });

    return updated;
  }

  async remove(
    projectId: string,
    milestoneId: string,
    scope: ProjectAccessScope,
    actorUserId?: string,
  ): Promise<milestones> {
    const project =
      await this.projectAccessResolver.getAccessibleProject(
        projectId,
        scope,
      );

    const before = await this.getOwnedOrThrow(
      projectId,
      milestoneId,
    );

    const removed = await this.prisma.milestones.delete({
      where: {
        id: before.id,
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'milestone.delete',
      resourceType: 'milestones',
      resourceId: removed.id,
      beforeJson: before,
    });

    return removed;
  }

  private async getOwnedOrThrow(
    projectId: string,
    milestoneId: string,
  ): Promise<milestones> {
    const milestone = await this.prisma.milestones.findFirst({
      where: {
        id: milestoneId,
        project_id: projectId,
      },
    });

    if (!milestone) {
      throw new NotFoundException(
        `Milestone ${milestoneId} not found`,
      );
    }

    return milestone;
  }
}