import { OrganizationsService } from './organizations.service';

describe('OrganizationsService.listActiveMembers', () => {
  it('lists WorkOS members with their role, named from the local users table', async () => {
    const prisma = {
      users: {
        findMany: jest.fn(() =>
          Promise.resolve([
            { id: 'user_1', name: 'Asha', email: 'asha@example.com' },
          ]),
        ),
      },
    };
    const membership = {
      listActiveMembers: jest.fn(() =>
        Promise.resolve([
          { userId: 'user_1', roleSlug: 'admin' },
          // Member whose user.created webhook has not landed yet.
          { userId: 'user_2', roleSlug: 'member' },
        ]),
      ),
    };
    const service = new OrganizationsService(
      prisma as never,
      {} as never,
      {} as never,
      membership as never,
    );

    const members = await service.listActiveMembers('org_1');

    expect(membership.listActiveMembers).toHaveBeenCalledWith('org_1');
    expect(prisma.users.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['user_1', 'user_2'] } },
      select: { id: true, name: true, email: true },
    });
    expect(members).toEqual([
      {
        userId: 'user_1',
        name: 'Asha',
        email: 'asha@example.com',
        roleId: 'admin',
      },
      { userId: 'user_2', name: null, email: null, roleId: 'member' },
    ]);
  });
});
