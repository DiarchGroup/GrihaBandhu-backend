import { ROLES } from '../../common/constants/permissions';
import { ProjectsService } from './projects.service';

// expect.objectContaining() is typed `any` in @types/jest — this keeps its
// result concretely typed so partial-match assertions below don't trip
// @typescript-eslint/no-unsafe-assignment.
function partial<T extends object>(sample: Partial<T>): T {
  return expect.objectContaining(sample) as T;
}

function buildServiceForCreateDemoProject(
  userOverride: Partial<{ name: string | null; email: string }> = {},
) {
  const tx = {
    projects: {
      create: jest.fn((args: { data: Record<string, unknown> }) => ({
        ...args.data,
        id: 'project_test',
      })),
    },
    user_project_roles: { create: jest.fn(() => undefined) },
    users: { update: jest.fn(() => undefined) },
  };
  const prisma = {
    $transaction: jest.fn((fn: (tx: typeof tx) => unknown) => fn(tx)),
  };
  const auditLogService = { record: jest.fn(() => undefined) };
  const usersService = {
    findOne: jest.fn(() => ({
      id: 'user_1',
      email: userOverride.email ?? 'demo@example.com',
      name: userOverride.name ?? null,
    })),
  };
  const service = new ProjectsService(
    prisma as never,
    auditLogService as never,
    {} as never, // ProjectAccessResolver — unused by createDemoProject/findMineForUser
    {} as never, // OrganizationMembershipService — unused by createDemoProject/findMineForUser
    usersService as never,
  );
  return { service, prisma, tx, auditLogService, usersService };
}

describe('ProjectsService.createDemoProject', () => {
  it('creates the project, assigns CLIENT_HOMEOWNER, and saves the phone inside one transaction', async () => {
    const { service, prisma, tx, auditLogService } =
      buildServiceForCreateDemoProject();

    const project = await service.createDemoProject(
      'user_1',
      'org_1',
      'My Dream Home',
      'Pune, Maharashtra',
      '+919876543210',
    );

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.projects.create).toHaveBeenCalledWith({
      data: partial({
        organization_id: 'org_1',
        project_name: 'My Dream Home',
        location: 'Pune, Maharashtra',
        customer_name: 'demo@example.com',
        progress_percent: 0,
        days_on_site: 0,
        days_remaining: 0,
        amount_paid_inr: 0,
        total_budget_inr: 0,
        alert_text: '',
      }),
    });
    expect(tx.user_project_roles.create).toHaveBeenCalledWith({
      data: partial({
        user_id: 'user_1',
        project_id: 'project_test',
        role_id: ROLES.CLIENT_HOMEOWNER,
        created_by: 'user_1',
      }),
    });
    expect(tx.users.update).toHaveBeenCalledWith({
      where: { id: 'user_1' },
      data: { phone: '+919876543210' },
    });
    expect(auditLogService.record).toHaveBeenCalledTimes(2);
    expect(project.id).toBe('project_test');
  });

  it("prefers the user's name over their email for customer_name when a name exists", async () => {
    const { service, tx } = buildServiceForCreateDemoProject({
      name: 'Asha Rao',
    });

    await service.createDemoProject(
      'user_1',
      'org_1',
      'My Dream Home',
      'Pune',
      '+919876543210',
    );

    expect(tx.projects.create).toHaveBeenCalledWith(
      partial({ data: partial({ customer_name: 'Asha Rao' }) }),
    );
  });
});

describe('ProjectsService.findMineForUser', () => {
  it("scopes strictly by the caller's user_id on non-revoked roles, not by organization", async () => {
    const findMany = jest.fn(() => [{ id: 'project_1' }]);
    const prisma = { projects: { findMany } };
    const service = new ProjectsService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const result = await service.findMineForUser('user_1');

    expect(findMany).toHaveBeenCalledWith({
      where: {
        user_project_roles: { some: { user_id: 'user_1', revoked_at: null } },
      },
    });
    expect(result).toEqual([{ id: 'project_1' }]);
  });
});
