import { Injectable, Logger } from '@nestjs/common';
import { WorkosService } from '../workos/workos.service';

@Injectable()
export class OrganizationMembershipService {
  private readonly logger = new Logger(OrganizationMembershipService.name);

  constructor(private readonly workos: WorkosService) {}

  async isActiveMember(
    userId: string,
    organizationId: string,
  ): Promise<boolean> {
    const memberships =
      await this.workos.userManagement.listOrganizationMemberships({
        organizationId,
        userId,
      });
    return memberships.data.some(
      (membership) => membership.status === 'active',
    );
  }

  // Revalidate current organization permissions for asynchronous work. Role
  // display names are insufficient: custom WorkOS roles can carry the grant.
  async hasPermission(
    userId: string,
    organizationId: string,
    permission: string,
  ): Promise<boolean> {
    const memberships =
      await this.workos.userManagement.listOrganizationMemberships({
        userId,
        organizationId,
      });
    const slugs = new Set(
      memberships.data
        .filter((item) => item.status === 'active')
        .flatMap((item) =>
          [item.role, ...(item.roles ?? [])].map((role) => role.slug),
        ),
    );
    const roles = await Promise.all(
      [...slugs].map((slug) =>
        this.workos.authorization.getOrganizationRole(organizationId, slug),
      ),
    );
    return roles.some((role) => role.permissions.includes(permission));
  }

  // WorkOS is the source of truth for who belongs to an organization and
  // with which role — the local user_org_roles table is not written at runtime.
  async listActiveMembers(
    organizationId: string,
  ): Promise<{ userId: string; roleSlug: string | null }[]> {
    const memberships =
      await this.workos.userManagement.listOrganizationMemberships({
        organizationId,
      });
    const all = await memberships.autoPagination();
    return all
      .filter((membership) => membership.status === 'active')
      .map((membership) => ({
        userId: membership.userId,
        roleSlug: membership.role?.slug ?? null,
      }));
  }

  async listActiveMemberIds(organizationId: string): Promise<string[]> {
    const members = await this.listActiveMembers(organizationId);
    return members.map((member) => member.userId);
  }

  async findActiveMemberIdByEmail(
    email: string,
    organizationId: string,
  ): Promise<string | null> {
    const users = await this.workos.userManagement.listUsers({ email });
    const user = users.data[0];
    if (!user) {
      return null;
    }
    const isMember = await this.isActiveMember(user.id, organizationId);
    return isMember ? user.id : null;
  }

  // Direct, invite-free membership (unlike ensureInvited below) — used by
  // Demo Project onboarding, where phone verification already established
  // trust and there's no separate person to send an email invite to.
  async ensureActiveMembership(
    userId: string,
    organizationId: string,
  ): Promise<void> {
    if (await this.isActiveMember(userId, organizationId)) {
      return;
    }
    await this.workos.userManagement.createOrganizationMembership({
      organizationId,
      userId,
    });
  }

  // Avoids sending a duplicate invitation email to the same not-yet-onboarded
  // address for a second project — WorkOS invitations are org-scoped, so one
  // pending invitation already covers every project they've been added to.
  async ensureInvited(
    email: string,
    organizationId: string,
    inviterUserId?: string,
  ): Promise<void> {
    const invitations = await this.workos.userManagement.listInvitations({
      organizationId,
      email,
    });
    const pendingInvitation = invitations.data.find(
      (invitation) => invitation.state === 'pending',
    );
    if (pendingInvitation) {
      this.logger.log(
        `skipped invite for ${email} in org ${organizationId}: pending invitation already exists (id=${pendingInvitation.id})`,
      );
      return;
    }
    const invitation = await this.workos.userManagement.sendInvitation({
      email,
      organizationId,
      inviterUserId,
    });
    this.logger.log(
      `sent invite for ${email} in org ${organizationId} (invitation id=${invitation.id}, state=${invitation.state})`,
    );
  }
}
