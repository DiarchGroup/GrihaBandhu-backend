
import { randomUUID } from 'node:crypto';
import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { building_progress_updates } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

import { CreateBuildingProgressDto } from './dto/create-building-progress.dto';
import { UpdateBuildingProgressDto } from './dto/update-building-progress.dto';

@Injectable()
export class BuildingProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
  ) {}

  // GET ALL BUILDING PROGRESS UPDATES
  findAll(
    organizationId: string,
  ): Promise<building_progress_updates[]> {
    return this.prisma.building_progress_updates.findMany({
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

  // GET PROGRESS UPDATES OF ONE PROJECT
  async findByProject(
    projectId: string,
    organizationId: string,
  ): Promise<building_progress_updates[]> {
    // First check whether project belongs to this organization
    await this.getProjectOrThrow(
      projectId,
      organizationId,
    );

    return this.prisma.building_progress_updates.findMany({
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

  // GET ONE PROGRESS UPDATE
  async findOne(
    id: string,
    organizationId: string,
  ): Promise<building_progress_updates> {
    return this.getOwnedOrThrow(
      id,
      organizationId,
    );
  }

  // CREATE BUILDING PROGRESS UPDATE
  async create(
    dto: CreateBuildingProgressDto,
    organizationId: string,
    actorUserId?: string,
  ): Promise<building_progress_updates> {
    await this.getProjectOrThrow(
      dto.projectId,
      organizationId,
    );

    const created =
      await this.prisma.building_progress_updates.create({
        data: {
          id: `building_progress_${randomUUID()}`,
          project_id: dto.projectId,
          title: dto.title,
          description: dto.description,
          status: dto.status,
          progress: dto.progress,
          sort_order: dto.sortOrder,
        },
      });

    // Create audit log
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'building_progress.create',
      resourceType: 'building_progress_updates',
      resourceId: created.id,
      afterJson: created,
    });

    return created;
  }

  // UPDATE BUILDING PROGRESS UPDATE
  async update(
    id: string,
    organizationId: string,
    dto: UpdateBuildingProgressDto,
    actorUserId?: string,
  ): Promise<building_progress_updates> {
    const before = await this.getOwnedOrThrow(
      id,
      organizationId,
    );

    // If projectId is being changed,
    // check that new project belongs to same organization.
    if (dto.projectId !== undefined) {
      await this.getProjectOrThrow(
        dto.projectId,
        organizationId,
      );
    }

    const updated =
      await this.prisma.building_progress_updates.update({
        where: {
          id,
        },

        // Partial update:
        // only fields supplied in PATCH request are updated.
        data: {
          ...(dto.projectId !== undefined && {
            project_id: dto.projectId,
          }),

          ...(dto.title !== undefined && {
            title: dto.title,
          }),

          ...(dto.description !== undefined && {
            description: dto.description,
          }),

          ...(dto.status !== undefined && {
            status: dto.status,
          }),

          ...(dto.progress !== undefined && {
            progress: dto.progress,
          }),

          ...(dto.sortOrder !== undefined && {
            sort_order: dto.sortOrder,
          }),
        },
      });

    // Create audit log
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'building_progress.update',
      resourceType: 'building_progress_updates',
      resourceId: id,
      beforeJson: before,
      afterJson: updated,
    });

    return updated;
  }

  // DELETE BUILDING PROGRESS UPDATE

  async remove(
    id: string,
    organizationId: string,
    actorUserId?: string,
  ): Promise<building_progress_updates> {
    // Check ownership before deleting
    const before = await this.getOwnedOrThrow(
      id,
      organizationId,
    );

    const removed =
      await this.prisma.building_progress_updates.delete({
        where: {
          id,
        },
      });

    // Create audit log
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'building_progress.delete',
      resourceType: 'building_progress_updates',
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

  // CHECK BUILDING PROGRESS OWNERSHIP

  private async getOwnedOrThrow(
    id: string,
    organizationId: string,
  ): Promise<building_progress_updates> {
    const progress =
      await this.prisma.building_progress_updates.findFirst({
        where: {
          id,
          projects: {
            organization_id: organizationId,
          },
        },
      });

    if (!progress) {
      throw new NotFoundException(
        `Building progress update ${id} not found`,
      );
    }

    return progress;
  }
}
