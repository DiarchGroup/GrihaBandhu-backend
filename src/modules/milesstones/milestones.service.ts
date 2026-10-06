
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

  // GET ALL MILESTONES
  findAll(
    organizationId: string,
  ): Promise<milestones[]> {
    return this.prisma.milestones.findMany({
      where: {
        projects: {
          organization_id: organizationId,
        },
      },
      orderBy: {
        sort_order: 'asc',
      },
    });
  }

  // GET MILESTONES OF ONE PROJECT
  async findByProject(
    projectId: string,
    organizationId: string,
  ): Promise<milestones[]> {
    // First check whether project belongs to this organization
    await this.getProjectOrThrow(
      projectId,
      organizationId,
    );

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
    id: string,
    organizationId: string,
  ): Promise<milestones> {
    return this.getOwnedOrThrow(
      id,
      organizationId,
    );
  }

  // CREATE MILESTONE
  async create(
    dto: CreateMilestonesDto,
    organizationId: string,
    actorUserId?: string,
  ): Promise<milestones> {
    // Check whether project belongs to this organization
    await this.getProjectOrThrow(
      dto.project_id,
      organizationId,
    );

    const created =
      await this.prisma.milestones.create({
        data: {
          id: `milestone_${randomUUID()}`,
          project_id: dto.project_id,
          title: dto.title,
          date_label: dto.date_label,
          status: dto.status,
          sort_order: dto.sort_order,
        },
      });

    // Create audit log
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
    id: string,
    organizationId: string,
    dto: UpdateMilestonesDto,
    actorUserId?: string,
  ): Promise<milestones> {
    // Get existing milestone and check ownership
    const before = await this.getOwnedOrThrow(
      id,
      organizationId,
    );

    // If project_id is being changed,
    // check that new project belongs to same organization.
    if (dto.project_id !== undefined) {
      await this.getProjectOrThrow(
        dto.project_id,
        organizationId,
      );
    }

    const updated =
      await this.prisma.milestones.update({
        where: {
          id,
        },

        // Partial update:
        // only fields supplied in PATCH request are updated.
        data: {
          ...(dto.project_id !== undefined && {
            project_id: dto.project_id,
          }),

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

    // Create audit log
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'milestone.update',
      resourceType: 'milestones',
      resourceId: id,
      beforeJson: before,
      afterJson: updated,
    });

    return updated;
  }

  // DELETE MILESTONE
  async remove(
    id: string,
    organizationId: string,
    actorUserId?: string,
  ): Promise<milestones> {
    // Check ownership before deleting
    const before = await this.getOwnedOrThrow(
      id,
      organizationId,
    );

    const removed =
      await this.prisma.milestones.delete({
        where: {
          id,
        },
      });

    // Create audit log
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'milestone.delete',
      resourceType: 'milestones',
      resourceId: id,
      beforeJson: before,
    });

    return removed;
  }

  // CHECK PROJECT OWNERSHIP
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

  // CHECK MILESTONE OWNERSHIP
  private async getOwnedOrThrow(
    id: string,
    organizationId: string,
  ): Promise<milestones> {
    const milestone =
      await this.prisma.milestones.findFirst({
        where: {
          id,
          projects: {
            organization_id: organizationId,
          },
        },
      });

    if (!milestone) {
      throw new NotFoundException(
        `Milestone ${id} not found`,
      );
    }

    return milestone;
  }
}

