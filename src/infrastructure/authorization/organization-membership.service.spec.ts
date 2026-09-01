import { OrganizationMembershipService } from './organization-membership.service';

function buildService(memberships: { status: string }[]) {
  const createOrganizationMembership = jest.fn(() => ({
    id: 'om_1',
    status: 'active' as const,
  }));
  const workos = {
    userManagement: {
      listOrganizationMemberships: jest.fn(() => ({
        data: memberships,
      })),
      createOrganizationMembership,
    },
  };
  const service = new OrganizationMembershipService(workos as never);
  return { service, createOrganizationMembership };
}

describe('OrganizationMembershipService.ensureActiveMembership', () => {
  it('does nothing when the user is already an active member', async () => {
    const { service, createOrganizationMembership } = buildService([
      { status: 'active' },
    ]);

    await service.ensureActiveMembership('user_1', 'org_1');

    expect(createOrganizationMembership).not.toHaveBeenCalled();
  });

  it('creates a membership when the user has no membership at all', async () => {
    const { service, createOrganizationMembership } = buildService([]);

    await service.ensureActiveMembership('user_1', 'org_1');

    expect(createOrganizationMembership).toHaveBeenCalledWith({
      organizationId: 'org_1',
      userId: 'user_1',
    });
  });

  it('creates a membership when an existing membership is only pending, not active', async () => {
    const { service, createOrganizationMembership } = buildService([
      { status: 'pending' },
    ]);

    await service.ensureActiveMembership('user_1', 'org_1');

    expect(createOrganizationMembership).toHaveBeenCalledWith({
      organizationId: 'org_1',
      userId: 'user_1',
    });
  });
});
