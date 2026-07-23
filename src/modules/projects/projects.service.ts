import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ROLES } from '../../common/constants/permissions';
import { projects } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { OrganizationMembershipService } from '../../infrastructure/authorization/organization-membership.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly organizationMembership: OrganizationMembershipService,
    private readonly usersService: UsersService,
  ) {}

  async create(
    dto: CreateProjectDto,
    organizationId: string,
    actorUserId?: string,
  ): Promise<projects> {
    const isPmEligible = await this.organizationMembership.isActiveMember(
      dto.projectManagerUserId,
      organizationId,
    );
    if (!isPmEligible) {
      throw new BadRequestException(
        'projectManagerUserId must belong to an active member of this organization',
      );
    }

    const clientUserId =
      await this.organizationMembership.findActiveMemberIdByEmail(
        dto.clientEmail,
        organizationId,
      );
    if (!clientUserId) {
      await this.organizationMembership.ensureInvited(
        dto.clientEmail,
        organizationId,
        actorUserId,
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const project = await tx.projects.create({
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

      await tx.user_project_roles.create({
        data: {
          id: `upr_${randomUUID()}`,
          user_id: dto.projectManagerUserId,
          project_id: project.id,
          role_id: ROLES.PROJECT_MANAGER,
          created_by: actorUserId!,
        },
      });

      if (clientUserId) {
        await tx.user_project_roles.create({
          data: {
            id: `upr_${randomUUID()}`,
            user_id: clientUserId,
            project_id: project.id,
            role_id: ROLES.CLIENT_HOMEOWNER,
            created_by: actorUserId!,
          },
        });
      } else {
        await tx.project_invitations.create({
          data: {
            id: `pinv_${randomUUID()}`,
            email: dto.clientEmail,
            organization_id: organizationId,
            project_id: project.id,
            role_id: ROLES.CLIENT_HOMEOWNER,
            invited_by: actorUserId!,
          },
        });
      }

      return project;
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'project.create',
      resourceType: 'projects',
      resourceId: created.id,
      afterJson: created,
    });
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      projectId: created.id,
      action: 'project.member.add',
      resourceType: 'user_project_roles',
      resourceId: dto.projectManagerUserId,
      afterJson: {
        userId: dto.projectManagerUserId,
        roleId: ROLES.PROJECT_MANAGER,
      },
    });
    if (clientUserId) {
      await this.auditLogService.record({
        actorUserId,
        organizationId,
        projectId: created.id,
        action: 'project.member.add',
        resourceType: 'user_project_roles',
        resourceId: clientUserId,
        afterJson: { userId: clientUserId, roleId: ROLES.CLIENT_HOMEOWNER },
      });
    } else {
      await this.auditLogService.record({
        actorUserId,
        organizationId,
        projectId: created.id,
        action: 'project.client_invitation.send',
        resourceType: 'project_invitations',
        resourceId: dto.clientEmail,
        afterJson: { email: dto.clientEmail, roleId: ROLES.CLIENT_HOMEOWNER },
      });
    }

    return created;
  }

  // Called from the invitation.accepted webhook once WorkOS confirms the
  // invitee has joined the org. Resolves every project this email was
  // invited to (there can be more than one, per project_invitations'
  // (email, project_id) uniqueness) and grants each pending role.
  async resolvePendingInvitationsForEmail(
    email: string,
    organizationId: string,
    workosUserId: string,
  ): Promise<void> {
    const pending = await this.prisma.project_invitations.findMany({
      where: { email, organization_id: organizationId, resolved_at: null },
    });
    if (pending.length === 0) {
      return;
    }

    // The local users shadow row must exist before user_project_roles can
    // reference it — user.created's webhook delivery isn't guaranteed to
    // land before invitation.accepted's.
    await this.usersService.ensureShadowRow({ id: workosUserId, email });

    for (const invitation of pending) {
      await this.prisma.$transaction(async (tx) => {
        await tx.user_project_roles.create({
          data: {
            id: `upr_${randomUUID()}`,
            user_id: workosUserId,
            project_id: invitation.project_id,
            role_id: invitation.role_id,
            created_by: invitation.invited_by,
          },
        });
        await tx.project_invitations.update({
          where: { id: invitation.id },
          data: { resolved_at: new Date() },
        });
      });

      await this.auditLogService.record({
        actorUserId: invitation.invited_by,
        organizationId,
        projectId: invitation.project_id,
        action: 'project.member.add',
        resourceType: 'user_project_roles',
        resourceId: workosUserId,
        afterJson: {
          userId: workosUserId,
          roleId: invitation.role_id,
          via: 'invitation.accepted',
        },
      });
    }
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
