
import { randomUUID } from 'node:crypto';

import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { milestones } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

import { CreateMilestonesDto } from './dto/create-milestones.dto';
import { UpdateMilestonesDto } from './dto/update-milestones.dto';

@Injectable()
export class MilestonesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
  ) {}

  // GET ALL MILESTONES FOR A PROJECT
  async findByProject(
    projectId: string,
    organizationId: string,
  ): Promise<milestones[]> {
    await this.getProjectOrThrow(projectId, organizationId);

    return this.prisma.milestones.findMany({
      where: {
        project_id: projectId,
        projects: {
          organization_id: organizationId,
        },
      },
      orderBy: {
        sort_order: 'asc',
      },
    });
  }

  // GET ONE MILESTONE
  async findOne(
    projectId: string,
    milestoneId: string,
    organizationId: string,
  ): Promise<milestones> {
    await this.getProjectOrThrow(projectId, organizationId);

    return this.getOwnedOrThrow(
      projectId,
      milestoneId,
      organizationId,
    );
  }

  // CREATE MILESTONE
  async create(
    projectId: string,
    dto: CreateMilestonesDto,
    organizationId: string,
    actorUserId?: string,
  ): Promise<milestones> {
    await this.getProjectOrThrow(projectId, organizationId);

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
      organizationId,
      action: 'milestone.create',
      resourceType: 'milestones',
      resourceId: created.id,
      afterJson: created,
    });

    return created;
  }

  // UPDATE MILESTONE
  async update(
    projectId: string,
    milestoneId: string,
    organizationId: string,
    dto: UpdateMilestonesDto,
    actorUserId?: string,
  ): Promise<milestones> {
    await this.getProjectOrThrow(projectId, organizationId);

    const before = await this.getOwnedOrThrow(
      projectId,
      milestoneId,
      organizationId,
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
      organizationId,
      action: 'milestone.update',
      resourceType: 'milestones',
      resourceId: updated.id,
      beforeJson: before,
      afterJson: updated,
    });

    return updated;
  }

  // DELETE MILESTONE
  async remove(
    projectId: string,
    milestoneId: string,
    organizationId: string,
    actorUserId?: string,
  ): Promise<milestones> {
    await this.getProjectOrThrow(projectId, organizationId);

    const before = await this.getOwnedOrThrow(
      projectId,
      milestoneId,
      organizationId,
    );

    const removed = await this.prisma.milestones.delete({
      where: {
        id: before.id,
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'milestone.delete',
      resourceType: 'milestones',
      resourceId: removed.id,
      beforeJson: before,
    });

    return removed;
  }

  // CHECK PROJECT EXISTS AND BELONGS TO ORGANIZATION
  private async getProjectOrThrow(
    projectId: string,
    organizationId: string,
  ) {
    const project = await this.prisma.projects.findFirst({
      where: {
        id: projectId,
        organization_id: organizationId,
      },
    });

    if (!project) {
      throw new NotFoundException(
        `Project ${projectId} not found`,
      );
    }

    return project;
  }

  // CHECK MILESTONE BELONGS TO PROJECT AND ORGANIZATION
  private async getOwnedOrThrow(
    projectId: string,
    milestoneId: string,
    organizationId: string,
  ): Promise<milestones> {
    const milestone = await this.prisma.milestones.findFirst({
      where: {
        id: milestoneId,
        project_id: projectId,
        projects: {
          organization_id: organizationId,
        },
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
