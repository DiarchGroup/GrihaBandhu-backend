import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { PERMISSIONS, ROLES } from '../../common/constants/permissions';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { projects } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { OrganizationMembershipService } from '../../infrastructure/authorization/organization-membership.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { computeProjectSchedule } from './project-schedule.util';

interface ResolvedSchedule {
  startDate: Date | null;
  endDate: Date | null;
  daysOnSite: number;
  daysRemaining: number;
}

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly organizationMembership: OrganizationMembershipService,
    private readonly usersService: UsersService,
  ) {}

  // startDate/endDate must be provided together (both or neither). When both
  // are present, daysOnSite/daysRemaining are derived from them rather than
  // taken from manual input — that's the whole point of setting a schedule.
  private resolveSchedule(
    startDateInput: string | undefined,
    endDateInput: string | undefined,
    existingStartDate: Date | null,
    existingEndDate: Date | null,
    manualDaysOnSite: number | undefined,
    manualDaysRemaining: number | undefined,
  ): ResolvedSchedule {
    const resultingStartDate =
      startDateInput !== undefined
        ? new Date(startDateInput)
        : existingStartDate;
    const resultingEndDate =
      endDateInput !== undefined ? new Date(endDateInput) : existingEndDate;

    if (!!resultingStartDate !== !!resultingEndDate) {
      throw new BadRequestException(
        'startDate and endDate must be provided together',
      );
    }

    if (!resultingStartDate || !resultingEndDate) {
      return {
        startDate: null,
        endDate: null,
        daysOnSite: manualDaysOnSite ?? 0,
        daysRemaining: manualDaysRemaining ?? 0,
      };
    }

    if (resultingEndDate < resultingStartDate) {
      throw new BadRequestException('endDate must be on or after startDate');
    }

    const schedule = computeProjectSchedule(
      resultingStartDate,
      resultingEndDate,
      new Date(),
    );
    return {
      startDate: resultingStartDate,
      endDate: resultingEndDate,
      daysOnSite: schedule.daysOnSite,
      daysRemaining: schedule.daysRemaining,
    };
  }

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
    if ((dto.amountPaidInr ?? 0) > dto.totalBudgetInr) {
      throw new BadRequestException(
        'Amount paid cannot exceed the total budget',
      );
    }
    const schedule = this.resolveSchedule(
      dto.startDate,
      dto.endDate,
      null,
      null,
      dto.daysOnSite,
      dto.daysRemaining,
    );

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
          days_on_site: schedule.daysOnSite,
          days_remaining: schedule.daysRemaining,
          start_date: schedule.startDate,
          end_date: schedule.endDate,
          amount_paid_inr: dto.amountPaidInr ?? 0,
          total_budget_inr: dto.totalBudgetInr,
          last_updated_at: new Date().toISOString(),
          alert_text: dto.alertText ?? '',
          status: dto.status ?? 'In Progress',
          project_type: 'REGULAR',
          site_state: dto.siteState,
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

  // Demo Project onboarding's project-creation path — a separate method from
  // create() above rather than a branch inside it, because the shape is
  // genuinely different (one self-service user, no project manager, no
  // separate client invite, no budget input) and create() is what every
  // organization-admin-driven project already depends on. Still the single
  // choke point for granting CLIENT_HOMEOWNER, per the invariant documented
  // in ProjectMembersService (that role is deliberately excluded from the
  // roles ProjectMembersService can assign).
  async createDemoProject(
    userId: string,
    organizationId: string,
    projectName: string,
    location: string,
    phone: string,
    verificationId?: string,
  ): Promise<projects> {
    const user = await this.usersService.findOne(userId);
    const customerName = user.name ?? user.email;

    let newlyCreated = false;
    const created = await this.prisma.$transaction(async (tx) => {
      const projectId = verificationId
        ? `project_${verificationId}`
        : `project_${randomUUID()}`;
      if (verificationId) {
        const verification = await tx.otp_verifications.findFirst({
          where: {
            id: verificationId,
            user_id: userId,
            phone,
            purpose: 'demo_project_phone_verification',
            verified_at: { not: null },
          },
        });
        if (!verification)
          throw new BadRequestException('Phone verification is required');
        const claimed = await tx.otp_verifications.updateMany({
          where: {
            id: verificationId,
            user_id: userId,
            verified_at: { not: null },
            project_id: null,
          },
          data: { project_id: projectId, consumed_at: new Date() },
        });
        if (claimed.count !== 1) {
          const completed = await tx.otp_verifications.findFirstOrThrow({
            where: { id: verificationId, user_id: userId },
          });
          return tx.projects.findFirstOrThrow({
            where: {
              id: completed.project_id!,
              organization_id: organizationId,
              user_project_roles: {
                some: { user_id: userId, revoked_at: null },
              },
            },
          });
        }
      }
      const project = await tx.projects.create({
        data: {
          id: projectId,
          organization_id: organizationId,
          customer_name: customerName,
          project_name: projectName,
          location,
          progress_percent: 0,
          days_on_site: 0,
          days_remaining: 0,
          amount_paid_inr: 0,
          total_budget_inr: 0,
          last_updated_at: new Date().toISOString(),
          alert_text: '',
          project_type: 'DEMO',
        },
      });

      await tx.user_project_roles.create({
        data: {
          id: `upr_${randomUUID()}`,
          user_id: userId,
          project_id: project.id,
          role_id: ROLES.CLIENT_HOMEOWNER,
          created_by: userId,
        },
      });

      await tx.users.update({ where: { id: userId }, data: { phone } });

      newlyCreated = true;
      return project;
    });

    if (!newlyCreated) return created;

    await this.auditLogService.record({
      actorUserId: userId,
      organizationId,
      action: 'project.demo.create',
      resourceType: 'projects',
      resourceId: created.id,
      afterJson: created,
    });
    await this.auditLogService.record({
      actorUserId: userId,
      organizationId,
      projectId: created.id,
      action: 'project.member.add',
      resourceType: 'user_project_roles',
      resourceId: userId,
      afterJson: { userId, roleId: ROLES.CLIENT_HOMEOWNER },
    });

    return created;
  }

  // Primary trigger is the invitation.accepted webhook, once WorkOS confirms
  // the invitee has joined the org. It's also called as a lazy-sync fallback
  // from the login callback, in case that webhook was never delivered — so
  // this must tolerate being invoked twice (concurrently or not) for the same
  // invitation without granting a duplicate role.
  //
  // Race safety: each invitation is claimed via an `UPDATE ... WHERE
  // resolved_at IS NULL` inside its own transaction before the role is
  // created. Postgres serializes concurrent UPDATEs on the same row, so only
  // one caller's update can match `resolved_at IS NULL`; the other sees 0
  // rows affected and skips — no lock statement or unique constraint needed.
  async resolvePendingInvitationsForEmail(
    email: string,
    organizationId: string,
    workosUserId: string,
    source: string = 'invitation.accepted',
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
      const claimed = await this.prisma.$transaction(async (tx) => {
        const result = await tx.project_invitations.updateMany({
          where: { id: invitation.id, resolved_at: null },
          data: { resolved_at: new Date() },
        });
        if (result.count === 0) {
          // Another concurrent call (webhook vs. lazy-sync, or a webhook
          // redelivery) already claimed this invitation — skip it.
          return false;
        }
        await tx.user_project_roles.create({
          data: {
            id: `upr_${randomUUID()}`,
            user_id: workosUserId,
            project_id: invitation.project_id,
            role_id: invitation.role_id,
            created_by: invitation.invited_by,
          },
        });
        return true;
      });

      if (!claimed) {
        continue;
      }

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
          via: source,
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

  // Scoped by user_id only (not organization_id) — deliberately: this is how
  // a caller with no organization yet (e.g. before Demo Project onboarding)
  // finds out they have no project at all.
  findMineForUser(userId: string): Promise<projects[]> {
    return this.prisma.projects.findMany({
      where: {
        user_project_roles: { some: { user_id: userId, revoked_at: null } },
      },
    });
  }

  // Returns projects the caller can actually manage members for: org admins
  // via PROJECT_CREATE, and project-scoped members who hold the USER_MANAGE
  // permission on an active assignment. This is intentionally narrower than
  // GET /projects, which is org-scoped and organization-admin oriented.
  async findManageableForUser(user: AuthenticatedUser): Promise<projects[]> {
    if (user.isPlatformAdmin) {
      return this.prisma.projects.findMany();
    }

    if (
      user.organizationId &&
      user.orgPermissions.includes(PERMISSIONS.PROJECT_CREATE)
    ) {
      return this.prisma.projects.findMany({
        where: { organization_id: user.organizationId },
      });
    }

    return this.prisma.projects.findMany({
      where: {
        user_project_roles: {
          some: {
            user_id: user.id,
            revoked_at: null,
            roles: {
              role_permissions: {
                some: { permission_id: PERMISSIONS.USER_MANAGE },
              },
            },
          },
        },
      },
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

    const resultingAmountPaidInr = dto.amountPaidInr ?? before.amount_paid_inr;
    const resultingTotalBudgetInr =
      dto.totalBudgetInr ?? before.total_budget_inr;
    if (resultingAmountPaidInr > resultingTotalBudgetInr) {
      throw new BadRequestException(
        'Amount paid cannot exceed the total budget',
      );
    }
    const schedule = this.resolveSchedule(
      dto.startDate,
      dto.endDate,
      before.start_date,
      before.end_date,
      dto.daysOnSite !== undefined ? dto.daysOnSite : before.days_on_site,
      dto.daysRemaining !== undefined
        ? dto.daysRemaining
        : before.days_remaining,
    );

    const updated = await this.prisma.projects.update({
      where: { id },
      data: {
        customer_name: dto.customerName,
        project_name: dto.projectName,
        location: dto.location,
        progress_percent: dto.progressPercent,
        days_on_site: schedule.daysOnSite,
        days_remaining: schedule.daysRemaining,
        start_date: schedule.startDate,
        end_date: schedule.endDate,
        amount_paid_inr: dto.amountPaidInr,
        total_budget_inr: dto.totalBudgetInr,
        alert_text: dto.alertText,
        status: dto.status,
        site_state: dto.siteState,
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

  async convertDemoToRegular(
    projectId: string,
    organizationId: string,
    actorUserId?: string,
  ): Promise<projects> {
    const project = await this.prisma.projects.findUnique({
      where: { id: projectId },
    });

    if (!project) {
      throw new BadRequestException('Project not found');
    }

    if (project.organization_id !== organizationId) {
      throw new BadRequestException(
        'Project does not belong to the caller organization',
      );
    }

    if (project.project_type !== 'DEMO') {
      throw new BadRequestException(
        'Only DEMO projects can be converted to REGULAR',
      );
    }

    const updated = await this.prisma.projects.update({
      where: { id: projectId },
      data: { project_type: 'REGULAR' },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId,
      projectId,
      action: 'project.convert.demo_to_regular',
      resourceType: 'projects',
      resourceId: projectId,
      beforeJson: project,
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
    // projects.id is referenced by onDelete: NoAction on most child tables
    // (see prisma/schema.prisma), so a bare projects.delete() fails with a
    // foreign key violation whenever any of these rows exist. Clear them in
    // dependency order inside one transaction first. user_project_roles,
    // project_invitations (onDelete: Cascade) and audit_logs
    // (onDelete: SetNull) are not listed here — Postgres handles those on
    // its own.
    const results = await this.prisma.$transaction([
      this.prisma.receipts.deleteMany({ where: { project_id: id } }),
      this.prisma.payment_intents.deleteMany({ where: { project_id: id } }),
      this.prisma.payment_milestones.deleteMany({ where: { project_id: id } }),
      this.prisma.estimate_change_requests.deleteMany({
        where: { project_id: id },
      }),
      this.prisma.estimate_versions.deleteMany({ where: { project_id: id } }),
      this.prisma.boq_lines.deleteMany({ where: { project_id: id } }),
      this.prisma.estimates.deleteMany({ where: { project_id: id } }),
      this.prisma.design_revisions.deleteMany({ where: { project_id: id } }),
      this.prisma.design_documents.deleteMany({ where: { project_id: id } }),
      this.prisma.milestones.deleteMany({ where: { project_id: id } }),
      this.prisma.planner_sessions.deleteMany({ where: { project_id: id } }),
      this.prisma.project_team.deleteMany({ where: { project_id: id } }),
      this.prisma.site_activity_logs.deleteMany({
        where: { project_id: id },
      }),
      this.prisma.site_cameras.deleteMany({ where: { project_id: id } }),
      this.prisma.projects.delete({ where: { id } }),
    ]);
    const removed = results[results.length - 1] as projects;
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
