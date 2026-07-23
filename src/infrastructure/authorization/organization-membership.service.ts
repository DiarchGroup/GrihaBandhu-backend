import { Injectable } from '@nestjs/common';
import { WorkosService } from '../workos/workos.service';

@Injectable()
export class OrganizationMembershipService {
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
    const hasPendingInvitation = invitations.data.some(
      (invitation) => invitation.state === 'pending',
    );
    if (hasPendingInvitation) {
      return;
    }
    await this.workos.userManagement.sendInvitation({
      email,
      organizationId,
      inviterUserId,
    });
  }
}
