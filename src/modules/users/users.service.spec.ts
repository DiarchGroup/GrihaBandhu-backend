import { UsersController } from './users.controller';
import { UsersService } from './users.service';

type Row = {
  id: string;
  projectRoles: { organization_id: string; revoked_at: Date | null }[];
};

type Where = {
  OR: [
    { id: { in: string[] } },
    {
      user_project_roles: {
        some: { projects: { organization_id: string } };
      };
    },
  ];
};

// Evaluates the where-clause findAll() builds against in-memory rows, so the
// test fails if the organization filter is dropped or mis-keyed.
function build(rows: Row[], workosMembers: Record<string, string[]>) {
  const prisma = {
    users: {
      findMany: jest.fn((args?: { where?: Where }) => {
        if (!args?.where) return Promise.resolve(rows);
        const [byId, byProject] = args.where.OR;
        const orgId =
          byProject.user_project_roles.some.projects.organization_id;
        return Promise.resolve(
          rows.filter(
            (u) =>
              byId.id.in.includes(u.id) ||
              u.projectRoles.some(
                (r) => r.organization_id === orgId && r.revoked_at === null,
              ),
          ),
        );
      }),
    },
  };
  const membership = {
    listActiveMemberIds: jest.fn((orgId: string) =>
      Promise.resolve(workosMembers[orgId] ?? []),
    ),
  };
  const controller = new UsersController(
    new UsersService(prisma as never, {} as never, membership as never),
  );
  return { controller, prisma, membership };
}

const rows: Row[] = [
  // Org admin: a WorkOS member with no project role.
  { id: 'a_admin', projectRoles: [] },
  // Invited client: project role, WorkOS membership not active yet.
  {
    id: 'a_invited',
    projectRoles: [{ organization_id: 'org_a', revoked_at: null }],
  },
  {
    id: 'a_revoked',
    projectRoles: [{ organization_id: 'org_a', revoked_at: new Date() }],
  },
  { id: 'b_admin', projectRoles: [] },
  {
    id: 'b_client',
    projectRoles: [{ organization_id: 'org_b', revoked_at: null }],
  },
];
const workosMembers = { org_a: ['a_admin'], org_b: ['b_admin', 'b_client'] };

describe('GET /users organization scoping', () => {
  it("an org admin cannot see another org's users", async () => {
    const { controller } = build(rows, workosMembers);

    const seen = await controller.findAll({
      id: 'a_admin',
      organizationId: 'org_a',
    } as never);

    expect(seen.map((u) => u.id)).toEqual(['a_admin', 'a_invited']);
  });

  it('takes membership from WorkOS for the session organization', async () => {
    const { controller, membership, prisma } = build(rows, workosMembers);

    const seen = await controller.findAll({
      id: 'b_admin',
      organizationId: 'org_b',
    } as never);

    expect(membership.listActiveMemberIds).toHaveBeenCalledWith('org_b');
    expect(seen.map((u) => u.id)).toEqual(['b_admin', 'b_client']);
    expect(prisma.users.findMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { id: { in: ['b_admin', 'b_client'] } },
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
    const { controller, membership } = build(rows, workosMembers);

    expect(() => controller.findAll({ id: 'x' } as never)).toThrow(
      'No organization context',
    );
    expect(membership.listActiveMemberIds).not.toHaveBeenCalled();
  });
});
