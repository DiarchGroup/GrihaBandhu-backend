import { Injectable } from '@nestjs/common';
import { organizations, projects } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { WorkosService } from '../../infrastructure/workos/workos.service';

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workos: WorkosService,
    private readonly auditLogService: AuditLogService,
  ) {}

  findAll(): Promise<organizations[]> {
    return this.prisma.organizations.findMany();
  }

  findById(organizationId: string): Promise<organizations | null> {
    return this.prisma.organizations.findUnique({
      where: { id: organizationId },
    });
  }

  findProjectsForOrganization(organizationId: string): Promise<projects[]> {
    return this.prisma.projects.findMany({
      where: { organization_id: organizationId },
    });
  }

  async listActiveMembers(organizationId: string) {
    const assignments = await this.prisma.user_org_roles.findMany({
      where: { organization_id: organizationId, revoked_at: null },
      include: { users: true },
    });
    return assignments.map((assignment) => ({
      userId: assignment.user_id,
      name: assignment.users.name,
      email: assignment.users.email,
      roleId: assignment.role_id,
    }));
  }

  async updateState(
    organizationId: string,
    state: string,
    actorUserId?: string,
  ): Promise<organizations> {
    const updated = await this.prisma.organizations.update({
      where: { id: organizationId },
      data: { state },
    });
    await this.auditLogService.record({
      actorUserId,
      organizationId,
      action: 'organization.update_state',
      resourceType: 'organizations',
      resourceId: organizationId,
      afterJson: { state },
    });
    return updated;
  }

  upsertFromWorkos(data: { id: string; name: string }): Promise<organizations> {
    return this.prisma.organizations.upsert({
      where: { id: data.id },
      update: { name: data.name },
      create: { id: data.id, name: data.name },
    });
  }

  async removeByIdIfExists(id: string): Promise<void> {
    await this.prisma.organizations.deleteMany({ where: { id } });
  }

  async sendInvitation(
    organizationId: string,
    dto: { email: string; roleSlug?: string },
    inviterUserId?: string,
  ) {
    const invitation = await this.workos.userManagement.sendInvitation({
      email: dto.email,
      organizationId,
      roleSlug: dto.roleSlug,
      inviterUserId,
    });
    await this.auditLogService.record({
      actorUserId: inviterUserId,
      organizationId,
      action: 'invitation.send',
      resourceType: 'invitation',
      resourceId: invitation.id,
      afterJson: invitation,
    });
    return invitation;
  }
}
