import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PROJECT_ASSIGNABLE_ROLE_IDS } from '../../common/constants/permissions';
import { user_project_roles } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { OrganizationMembershipService } from '../../infrastructure/authorization/organization-membership.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { AddProjectMemberByEmailDto } from './dto/add-project-member-by-email.dto';
import { AddProjectMemberDto } from './dto/add-project-member.dto';
import { UpdateProjectMemberDto } from './dto/update-project-member.dto';

@Injectable()
export class ProjectMembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly organizationMembership: OrganizationMembershipService,
    private readonly usersService: UsersService,
  ) {}

  async list(projectId: string, scope: ProjectAccessScope) {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    const assignments = await this.prisma.user_project_roles.findMany({
      where: { project_id: projectId, revoked_at: null },
      select: {
        user_id: true,
        created_at: true,
        roles: { select: { id: true, name: true } },
      },
      orderBy: { created_at: 'asc' },
    });
    return assignments.map((assignment) => ({
      userId: assignment.user_id,
      role: assignment.roles,
      assignedAt: assignment.created_at,
    }));
  }

  async add(
    projectId: string,
    scope: ProjectAccessScope,
    dto: AddProjectMemberDto,
    actorUserId?: string,
  ): Promise<user_project_roles> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    this.assertAssignableRole(dto.roleId);

    const isMember = await this.organizationMembership.isActiveMember(
      dto.userId,
      project.organization_id,
    );
    if (!isMember) {
      throw new BadRequestException(
        "userId must belong to an active member of this project's organization",
      );
    }

    const created = await this.prisma.user_project_roles.create({
      data: {
        id: `upr_${randomUUID()}`,
        user_id: dto.userId,
        project_id: projectId,
        role_id: dto.roleId,
        created_by: actorUserId!,
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'project.member.add',
      resourceType: 'user_project_roles',
      resourceId: dto.userId,
      afterJson: { userId: dto.userId, roleId: dto.roleId },
    });

    return created;
  }

  async addByEmail(
    projectId: string,
    scope: ProjectAccessScope,
    dto: AddProjectMemberByEmailDto,
    actorUserId?: string,
  ): Promise<user_project_roles | void> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    this.assertAssignableRole(dto.roleId);

    const userId = await this.organizationMembership.findActiveMemberIdByEmail(
      dto.email,
      project.organization_id,
    );

    if (userId) {
      await this.usersService.ensureShadowRow({ id: userId, email: dto.email });
      return this.add(
        projectId,
        scope,
        { userId, roleId: dto.roleId },
        actorUserId,
      );
    }

    await this.organizationMembership.ensureInvited(
      dto.email,
      project.organization_id,
      actorUserId,
    );

    const existing = await this.prisma.project_invitations.findFirst({
      where: {
        email: dto.email,
        organization_id: project.organization_id,
        project_id: projectId,
        resolved_at: null,
      },
    });

    if (!existing) {
      await this.prisma.project_invitations.create({
        data: {
          id: `pinv_${randomUUID()}`,
          email: dto.email,
          organization_id: project.organization_id,
          project_id: projectId,
          role_id: dto.roleId,
          invited_by: actorUserId!,
        },
      });
    }

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'project.member.invitation.send',
      resourceType: 'project_invitations',
      resourceId: dto.email,
      afterJson: { email: dto.email, roleId: dto.roleId },
    });
  }

  async update(
    projectId: string,
    scope: ProjectAccessScope,
    userId: string,
    dto: UpdateProjectMemberDto,
    actorUserId?: string,
  ): Promise<user_project_roles> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    this.assertAssignableRole(dto.roleId);

    const active = await this.findActiveAssignment(projectId, userId);
    if (!active) {
      throw new NotFoundException(
        `No active role assignment for user ${userId} on project ${projectId}`,
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.user_project_roles.update({
        where: { id: active.id },
        data: { revoked_at: new Date() },
      });
      return tx.user_project_roles.create({
        data: {
          id: `upr_${randomUUID()}`,
          user_id: userId,
          project_id: projectId,
          role_id: dto.roleId,
          created_by: actorUserId!,
        },
      });
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'project.member.role_change',
      resourceType: 'user_project_roles',
      resourceId: userId,
      beforeJson: { roleId: active.role_id },
      afterJson: { roleId: dto.roleId },
    });

    return created;
  }

  async remove(
    projectId: string,
    scope: ProjectAccessScope,
    userId: string,
    actorUserId?: string,
  ): Promise<void> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    const active = await this.findActiveAssignment(projectId, userId);
    if (!active) {
      throw new NotFoundException(
        `No active role assignment for user ${userId} on project ${projectId}`,
      );
    }

    await this.prisma.user_project_roles.update({
      where: { id: active.id },
      data: { revoked_at: new Date() },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'project.member.remove',
      resourceType: 'user_project_roles',
      resourceId: userId,
      beforeJson: { roleId: active.role_id },
    });
  }

  private findActiveAssignment(projectId: string, userId: string) {
    return this.prisma.user_project_roles.findFirst({
      where: { project_id: projectId, user_id: userId, revoked_at: null },
    });
  }

  private assertAssignableRole(roleId: string): void {
    if (!PROJECT_ASSIGNABLE_ROLE_IDS.includes(roleId)) {
      throw new BadRequestException(
        `roleId must be one of: ${PROJECT_ASSIGNABLE_ROLE_IDS.join(', ')}`,
      );
    }
  }
}
