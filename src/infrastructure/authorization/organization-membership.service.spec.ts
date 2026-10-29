import type { WorkosService } from '../workos/workos.service';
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

describe('OrganizationMembershipService.listActiveMembers', () => {
  function buildList() {
    const autoPagination = jest.fn(() =>
      Promise.resolve([
        { userId: 'user_1', status: 'active', role: { slug: 'admin' } },
        { userId: 'user_2', status: 'pending', role: { slug: 'member' } },
        { userId: 'user_3', status: 'inactive', role: { slug: 'member' } },
        { userId: 'user_4', status: 'active' },
      ]),
    );
    const listOrganizationMemberships = jest.fn(() => ({ autoPagination }));
    const service = new OrganizationMembershipService({
      userManagement: { listOrganizationMemberships },
    } as never);
    return { service, listOrganizationMemberships };
  }

  it('returns active members across every page with their WorkOS role', async () => {
    const { service, listOrganizationMemberships } = buildList();

    await expect(service.listActiveMembers('org_1')).resolves.toEqual([
      { userId: 'user_1', roleSlug: 'admin' },
      { userId: 'user_4', roleSlug: null },
    ]);
    expect(listOrganizationMemberships).toHaveBeenCalledWith({
      organizationId: 'org_1',
    });
  });

  it('listActiveMemberIds returns just the ids', async () => {
    const { service } = buildList();

    await expect(service.listActiveMemberIds('org_1')).resolves.toEqual([
      'user_1',
      'user_4',
    ]);
  });
});

describe('async organization authority', () => {
  const list = jest.fn();
  const role = jest.fn();
  const service = new OrganizationMembershipService({
    userManagement: { listOrganizationMemberships: list },
    authorization: { getOrganizationRole: role },
  } as unknown as WorkosService);
  beforeEach(() => {
    jest.resetAllMocks();
  });
  it('uses actual permissions of active custom roles and deduplicates slugs', async () => {
    list.mockResolvedValue({
      data: [
        {
          status: 'active',
          role: { slug: 'custom' },
          roles: [{ slug: 'custom' }, { slug: 'extra' }],
        },
        { status: 'inactive', role: { slug: 'admin' } },
      ],
    });
    role.mockImplementation((_org: string, slug: string) =>
      Promise.resolve({
        permissions: slug === 'custom' ? ['project:create'] : [],
      }),
    );
    await expect(
      service.hasPermission('user', 'org', 'project:create'),
    ).resolves.toBe(true);
    expect(role.mock.calls).toEqual([
      ['org', 'custom'],
      ['org', 'extra'],
    ]);
  });
  it('rejects revoked memberships and lets lookup outages surface before paid work', async () => {
    list.mockResolvedValue({
      data: [{ status: 'inactive', role: { slug: 'admin' } }],
    });
    await expect(
      service.hasPermission('user', 'org', 'project:create'),
    ).resolves.toBe(false);
    expect(role).not.toHaveBeenCalled();
    list.mockRejectedValueOnce(new Error('lookup unavailable'));
    await expect(
      service.hasPermission('user', 'org', 'project:create'),
    ).rejects.toThrow('lookup unavailable');
  });
});
