import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { projects } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
    private readonly projectAccessResolver: ProjectAccessResolver,
  ) {}

  async create(
    dto: CreateProjectDto,
    organizationId: string,
    actorUserId?: string,
  ): Promise<projects> {
    const created = await this.prisma.projects.create({
      data: {
        id: `project_${randomUUID()}`,
        organization_id: organizationId,
        customer_name: dto.customerName,
        project_name: dto.projectName,
        location: dto.location,
        progress_percent: dto.progressPercent ?? 0,
        days_on_site: dto.daysOnSite ?? 0,
        days_remaining: dto.daysRemaining ?? 0,
        amount_paid_inr: dto.amountPaidInr ?? 0,
        total_budget_inr: dto.totalBudgetInr,
        last_updated_at: new Date().toISOString(),
        alert_text: dto.alertText ?? '',
      },
    });
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'project.create',
      resourceType: 'projects',
      resourceId: created.id,
      afterJson: created,
    });
    return created;
  }

  // Tenant scoping: every read/write is explicitly filtered by the caller's
  // own organization_id, so a project id from another organization simply
  // won't match, regardless of how it was guessed or supplied.
  findAllForOrganization(organizationId: string): Promise<projects[]> {
    return this.prisma.projects.findMany({
      where: { organization_id: organizationId },
    });
  }

  async update(
    id: string,
    scope: ProjectAccessScope,
    dto: UpdateProjectDto,
    actorUserId?: string,
  ): Promise<projects> {
    const before = await this.projectAccessResolver.getAccessibleProject(
      id,
      scope,
    );
    const updated = await this.prisma.projects.update({
      where: { id },
      data: {
        customer_name: dto.customerName,
        project_name: dto.projectName,
        location: dto.location,
        progress_percent: dto.progressPercent,
        days_on_site: dto.daysOnSite,
        days_remaining: dto.daysRemaining,
        amount_paid_inr: dto.amountPaidInr,
        total_budget_inr: dto.totalBudgetInr,
        alert_text: dto.alertText,
        last_updated_at: new Date().toISOString(),
      },
    });
    await this.auditLogService.record({
      actorUserId,
      organizationId: before.organization_id,
      action: 'project.update',
      resourceType: 'projects',
      resourceId: id,
      beforeJson: before,
      afterJson: updated,
    });
    return updated;
  }

  async remove(
    id: string,
    scope: ProjectAccessScope,
    actorUserId?: string,
  ): Promise<projects> {
    const before = await this.projectAccessResolver.getAccessibleProject(
      id,
      scope,
    );
    const removed = await this.prisma.projects.delete({ where: { id } });
    await this.auditLogService.record({
      actorUserId,
      organizationId: before.organization_id,
      action: 'project.delete',
      resourceType: 'projects',
      resourceId: id,
      beforeJson: before,
    });
    return removed;
  }
}
