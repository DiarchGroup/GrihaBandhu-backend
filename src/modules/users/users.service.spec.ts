import { UsersController } from './users.controller';
import { UsersService } from './users.service';

type Row = {
  id: string;
  orgRoles: { organization_id: string; revoked_at: Date | null }[];
  projectRoles: { organization_id: string; revoked_at: Date | null }[];
};

// Evaluates the where-clause findAll() builds against in-memory rows, so the
// test fails if the organization filter is dropped or mis-keyed.
function fakePrisma(rows: Row[]) {
  return {
    users: {
      findMany: jest.fn(
        (args?: {
          where?: {
            OR: [
              { user_org_roles: { some: { organization_id: string } } },
              unknown,
            ];
          };
        }) => {
          const orgId = args?.where?.OR[0].user_org_roles.some.organization_id;
          if (!orgId) return Promise.resolve(rows);
          const active = (r: {
            organization_id: string;
            revoked_at: Date | null;
          }) => r.organization_id === orgId && r.revoked_at === null;
          return Promise.resolve(
            rows.filter(
              (u) => u.orgRoles.some(active) || u.projectRoles.some(active),
            ),
          );
        },
      ),
    },
  };
}

const rows: Row[] = [
  {
    id: 'a_admin',
    orgRoles: [{ organization_id: 'org_a', revoked_at: null }],
    projectRoles: [],
  },
  {
    id: 'a_client',
    orgRoles: [],
    projectRoles: [{ organization_id: 'org_a', revoked_at: null }],
  },
  {
    id: 'a_revoked',
    orgRoles: [{ organization_id: 'org_a', revoked_at: new Date() }],
    projectRoles: [],
  },
  {
    id: 'b_admin',
    orgRoles: [{ organization_id: 'org_b', revoked_at: null }],
    projectRoles: [],
  },
];

describe('GET /users organization scoping', () => {
  const prisma = fakePrisma(rows);
  const controller = new UsersController(
    new UsersService(prisma as never, {} as never),
  );

  it("an org admin cannot see another org's users", async () => {
    const seen = await controller.findAll({
      id: 'a_admin',
      organizationId: 'org_a',
    } as never);

    expect(seen.map((u) => u.id)).toEqual(['a_admin', 'a_client']);
  });

  it('filters on the session organization and on unrevoked roles', async () => {
    await controller.findAll({
      id: 'b_admin',
      organizationId: 'org_b',
    } as never);

    expect(prisma.users.findMany).toHaveBeenLastCalledWith({
      where: {
        OR: [
          {
            user_org_roles: {
              some: { organization_id: 'org_b', revoked_at: null },
            },
          },
          {
            user_project_roles: {
              some: {
                revoked_at: null,
                projects: { organization_id: 'org_b' },
              },
            },
          },
        ],
      },
    });
  });

  it('refuses a caller with no organization context', () => {
    expect(() => controller.findAll({ id: 'x' } as never)).toThrow(
      'No organization context',
    );
  });
});
