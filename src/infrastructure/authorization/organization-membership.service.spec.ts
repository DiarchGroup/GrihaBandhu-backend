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

describe('OrganizationMembershipService.listActiveMemberIds', () => {
  it('returns active members across every page, skipping pending and inactive', async () => {
    const autoPagination = jest.fn(() =>
      Promise.resolve([
        { userId: 'user_1', status: 'active' },
        { userId: 'user_2', status: 'pending' },
        { userId: 'user_3', status: 'inactive' },
        { userId: 'user_4', status: 'active' },
      ]),
    );
    const listOrganizationMemberships = jest.fn(() => ({ autoPagination }));
    const service = new OrganizationMembershipService({
      userManagement: { listOrganizationMemberships },
    } as never);

    await expect(service.listActiveMemberIds('org_1')).resolves.toEqual([
      'user_1',
      'user_4',
    ]);
    expect(listOrganizationMemberships).toHaveBeenCalledWith({
      organizationId: 'org_1',
    });
  });
});
