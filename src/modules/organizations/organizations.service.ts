import { Injectable } from '@nestjs/common';
import { organizations, projects } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { OrganizationMembershipService } from '../../infrastructure/authorization/organization-membership.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { WorkosService } from '../../infrastructure/workos/workos.service';

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workos: WorkosService,
    private readonly auditLogService: AuditLogService,
    private readonly organizationMembership: OrganizationMembershipService,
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

  // Membership and the org-level role both come from WorkOS; the local users
  // table only supplies the display name and email. A member whose
  // user.created webhook has not landed yet is still listed, without those.
  async listActiveMembers(organizationId: string) {
    const members =
      await this.organizationMembership.listActiveMembers(organizationId);
    const rows = await this.prisma.users.findMany({
      where: { id: { in: members.map((member) => member.userId) } },
      select: { id: true, name: true, email: true },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return members.map((member) => ({
      userId: member.userId,
      name: byId.get(member.userId)?.name ?? null,
      email: byId.get(member.userId)?.email ?? null,
      // The WorkOS role slug, e.g. "admin" or "member".
      roleId: member.roleSlug,
    }));
  }

  async updateState(
    organizationId: string,
    state: string,
    actorUserId?: string,
  ): Promise<organizations> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.organizations.update({
        where: { id: organizationId },
        data: { state },
      });
      await this.auditLogService.record(
        {
          actorUserId,
          organizationId,
          action: 'organization.update_state',
          resourceType: 'organizations',
          resourceId: organizationId,
          afterJson: { state },
        },
        tx,
      );
      return updated;
    });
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
