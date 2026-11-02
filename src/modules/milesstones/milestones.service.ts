import { randomUUID } from 'node:crypto';
import {
  ConflictException,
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
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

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
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    return this.getOwnedOrThrow(projectId, milestoneId);
  }

  async create(
    projectId: string,
    scope: ProjectAccessScope,
    dto: CreateMilestonesDto,
    actorUserId?: string,
  ): Promise<milestones> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    return this.prisma.$transaction(async (tx) => {
      const id = `milestone_${dto.requestKey ?? randomUUID()}`;
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))::text`;
      const prior = await tx.milestones.findUnique({ where: { id } });

      if (prior) {
        if (
          prior.project_id !== projectId ||
          prior.title !== dto.title ||
          prior.date_label !== dto.date_label ||
          prior.status !== dto.status ||
          prior.sort_order !== dto.sort_order
        )
          throw new ConflictException(
            'This milestone request key has already been used',
          );
        return prior;
      }

      // Check duplicate milestone title within the same project.
      await tx.$queryRaw`
  SELECT pg_advisory_xact_lock(
    hashtext(${`milestone-title:${projectId}:${dto.title.toLowerCase()}`})
  )::text
`;

      const duplicate = await tx.milestones.findFirst({
        where: {
          project_id: projectId,
          title: {
            equals: dto.title,
            mode: 'insensitive',
          },
        },
      });

      if (duplicate) {
        throw new ConflictException(
          'A milestone with this title already exists in this project',
        );
      }

      const created = await tx.milestones.create({
        data: {
          id,
          project_id: projectId,
          title: dto.title,
          date_label: dto.date_label,
          status: dto.status,
          sort_order: dto.sort_order,
        },
      });
      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'milestone.create',
          resourceType: 'milestones',
          resourceId: id,
          afterJson: created,
        },
        tx,
      );
      return created;
    });
  }

  async update(
    projectId: string,
    milestoneId: string,
    scope: ProjectAccessScope,
    dto: UpdateMilestonesDto,
    actorUserId?: string,
  ): Promise<milestones> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${milestoneId}))::text`;
      const before = await tx.milestones.findFirst({
        where: { id: milestoneId, project_id: projectId },
      });
      if (!before) throw new NotFoundException('Milestone not found');
      const { title, date_label, status, sort_order } = dto;

      if (title !== undefined) {
        await tx.$queryRaw`
  SELECT pg_advisory_xact_lock(
    hashtext(${`milestone-title:${projectId}:${title.toLowerCase()}`})
  )::text
`;

        const duplicate = await tx.milestones.findFirst({
          where: {
            project_id: projectId,
            id: { not: milestoneId },
            title: {
              equals: title,
              mode: 'insensitive',
            },
          },
        });

        if (duplicate) {
          throw new ConflictException(
            'A milestone with this title already exists in this project',
          );
        }
      }
      const updated = await tx.milestones.update({
        where: { id: milestoneId, project_id: projectId },
        data: { title, date_label, status, sort_order },
      });
      if (JSON.stringify(before) !== JSON.stringify(updated))
        await this.auditLogService.record(
          {
            actorUserId,
            organizationId: project.organization_id,
            projectId,
            action: 'milestone.update',
            resourceType: 'milestones',
            resourceId: milestoneId,
            beforeJson: before,
            afterJson: updated,
          },
          tx,
        );
      return updated;
    });
  }

  async remove(
    projectId: string,
    milestoneId: string,
    scope: ProjectAccessScope,
    actorUserId?: string,
  ): Promise<milestones> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${milestoneId}))::text`;
      const before = await tx.milestones.findFirst({
        where: { id: milestoneId, project_id: projectId },
      });
      if (!before) throw new NotFoundException('Milestone not found');
      const removed = await tx.milestones.delete({
        where: { id: milestoneId, project_id: projectId },
      });
      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'milestone.delete',
          resourceType: 'milestones',
          resourceId: milestoneId,
          beforeJson: before,
        },
        tx,
      );
      return removed;
    });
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
      throw new NotFoundException(`Milestone ${milestoneId} not found`);
    }

    return milestone;
  }
}
