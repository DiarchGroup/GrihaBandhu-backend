/* eslint-disable @typescript-eslint/no-unsafe-assignment,
  @typescript-eslint/no-unsafe-member-access */

import { BadRequestException } from '@nestjs/common';
import { ROLES } from '../../common/constants/permissions';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { OrganizationMembershipService } from '../../infrastructure/authorization/organization-membership.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { UsersService } from '../users/users.service';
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
  const tx: any = {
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
    $transaction: jest.fn((fn: (tx: any) => unknown) => fn(tx)),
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
        project_type: 'DEMO',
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

describe('ProjectsService verified onboarding transaction', () => {
  it('binds verification to user and phone and commits its claim with the project', async () => {
    const f = buildServiceForCreateDemoProject();
    f.tx.otp_verifications = {
      findFirst: jest.fn().mockResolvedValue({ id: 'otp1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    await f.service.createDemoProject(
      'user_1',
      'org_demo',
      'Home',
      'Pune',
      '+919876543210',
      'otp1',
    );
    expect(f.tx.otp_verifications.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'otp1',
        user_id: 'user_1',
        phone: '+919876543210',
        purpose: 'demo_project_phone_verification',
        verified_at: { not: null },
      },
    });
    expect(f.tx.projects.create).toHaveBeenCalledWith({
      data: partial({ id: 'project_otp1' }),
    });
    expect(f.tx.otp_verifications.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'otp1',
        user_id: 'user_1',
        verified_at: { not: null },
        project_id: null,
      },
      data: partial({ project_id: 'project_otp1' }),
    });
  });
  it('returns the same owned project after a concurrent claim or lost response', async () => {
    const f = buildServiceForCreateDemoProject();
    f.tx.otp_verifications = {
      findFirst: jest
        .fn()
        .mockResolvedValue({ id: 'otp1', project_id: 'project_otp1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findFirstOrThrow: jest
        .fn()
        .mockResolvedValue({ project_id: 'project_otp1' }),
    };
    f.tx.projects.findFirstOrThrow = jest
      .fn()
      .mockResolvedValue({ id: 'project_otp1' });
    expect(
      await f.service.createDemoProject(
        'user_1',
        'org_demo',
        'Home',
        'Pune',
        '+919876543210',
        'otp1',
      ),
    ).toEqual({ id: 'project_otp1' });
    expect(f.tx.projects.findFirstOrThrow).toHaveBeenCalledWith({
      where: {
        id: 'project_otp1',
        organization_id: 'org_demo',
        user_project_roles: { some: { user_id: 'user_1', revoked_at: null } },
      },
    });
    expect(f.tx.projects.create).not.toHaveBeenCalled();
    expect(f.auditLogService.record).not.toHaveBeenCalled();
  });
  it('refuses an unverified or foreign-user token before creating a project', async () => {
    const f = buildServiceForCreateDemoProject();
    f.tx.otp_verifications = { findFirst: jest.fn().mockResolvedValue(null) };
    await expect(
      f.service.createDemoProject(
        'user_1',
        'org_demo',
        'Home',
        'Pune',
        '+919876543210',
        'foreign',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(f.tx.projects.create).not.toHaveBeenCalled();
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

describe('ProjectsService.findManageableForUser', () => {
  it('returns all org projects for org admins and only user-manage projects for project-scoped members', async () => {
    const findMany = jest.fn(() => [{ id: 'project_1' }, { id: 'project_2' }]);
    const prisma = { projects: { findMany } };
    const service = new ProjectsService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const result = await service.findManageableForUser({
      id: 'user_1',
      email: 'manager@example.com',
      roles: [],
      orgRoles: [],
      orgPermissions: ['project:create'],
      organizationId: 'org_1',
      isPlatformAdmin: false,
    });

    expect(findMany).toHaveBeenCalledWith({
      where: { organization_id: 'org_1' },
    });
    expect(result).toEqual([{ id: 'project_1' }, { id: 'project_2' }]);

    const projectScopedFindMany = jest.fn(() => [{ id: 'project_3' }]);
    const projectScopedPrisma = {
      projects: { findMany: projectScopedFindMany },
    };
    const scopedService = new ProjectsService(
      projectScopedPrisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const scopedResult = await scopedService.findManageableForUser({
      id: 'user_2',
      email: 'pm@example.com',
      roles: [],
      orgRoles: [],
      orgPermissions: [],
      organizationId: 'org_1',
      isPlatformAdmin: false,
    });

    expect(projectScopedFindMany).toHaveBeenCalledWith({
      where: {
        user_project_roles: {
          some: {
            user_id: 'user_2',
            revoked_at: null,
            roles: {
              role_permissions: {
                some: { permission_id: 'user:manage' },
              },
            },
          },
        },
      },
    });
    expect(scopedResult).toEqual([{ id: 'project_3' }]);
  });
});

const BASE_PROJECT = {
  id: 'project_1',
  organization_id: 'org_1',
  amount_paid_inr: 0,
  total_budget_inr: 1_000,
  days_on_site: 0,
  days_remaining: 0,
  start_date: null,
  end_date: null,
  status: 'In Progress',
};

const CREATE_DTO = {
  customerName: 'Rohan Sharma',
  clientEmail: 'rohan@example.com',
  projectManagerUserId: 'user_pm',
  projectName: 'Villa Patna',
  location: 'Patna, Bihar',
  totalBudgetInr: 1_000,
};

describe('ProjectsService update() schedule + budget guards', () => {
  const auditLogService = { record: jest.fn() } as unknown as AuditLogService;
  const organizationMembership = {} as unknown as OrganizationMembershipService;
  const usersService = {} as unknown as UsersService;

  function serviceWith(before: Partial<typeof BASE_PROJECT>) {
    const projectAccessResolver = {
      getAccessibleProject: jest
        .fn()
        .mockResolvedValue({ ...BASE_PROJECT, ...before }),
    } as unknown as ProjectAccessResolver;
    const update = jest.fn((args: any) =>
      Promise.resolve({ ...BASE_PROJECT, ...before, ...args.data }),
    );
    const prisma = { projects: { update } } as unknown as PrismaService;
    const service = new ProjectsService(
      prisma,
      auditLogService,
      projectAccessResolver,
      organizationMembership,
      usersService,
    );
    return { service, update };
  }

  it('rejects amountPaidInr that would exceed the existing total budget', async () => {
    const { service } = serviceWith({ total_budget_inr: 1_000 });

    await expect(
      service.update('project_1', {} as never, { amountPaidInr: 1_500 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects startDate provided without endDate', async () => {
    const { service } = serviceWith({});

    await expect(
      service.update('project_1', {} as never, {
        startDate: '2026-01-01',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an endDate before startDate', async () => {
    const { service } = serviceWith({});

    await expect(
      service.update('project_1', {} as never, {
        startDate: '2026-02-01',
        endDate: '2026-01-01',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('derives daysOnSite/daysRemaining from startDate/endDate, overriding manual input', async () => {
    const { service, update } = serviceWith({});

    await service.update('project_1', {} as never, {
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      daysOnSite: 999,
      daysRemaining: 999,
    });

    const [[args]] = update.mock.calls;
    expect(args.data.start_date).toEqual(new Date('2026-01-01'));
    expect(args.data.end_date).toEqual(new Date('2026-01-31'));
    expect(
      Number(args.data.days_on_site) + Number(args.data.days_remaining),
    ).toBe(30);
  });

  it('keeps manual daysOnSite/daysRemaining when no schedule is set', async () => {
    const { service, update } = serviceWith({});

    await service.update('project_1', {} as never, {
      daysOnSite: 12,
      daysRemaining: 40,
    });

    const [[args]] = update.mock.calls;
    expect(args.data.start_date).toBeNull();
    expect(args.data.days_on_site).toBe(12);
    expect(args.data.days_remaining).toBe(40);
  });

  it('passes an explicit status through to the update', async () => {
    const { service, update } = serviceWith({ status: 'In Progress' });

    await service.update('project_1', {} as never, { status: 'Delayed' });

    const [[args]] = update.mock.calls;
    expect(args.data.status).toBe('Delayed');
  });

  it('leaves status untouched when not provided', async () => {
    const { service, update } = serviceWith({ status: 'On Track' });

    await service.update('project_1', {} as never, { alertText: 'note' });

    const [[args]] = update.mock.calls;
    expect(args.data.status).toBeUndefined();
  });
});

describe('ProjectsService create() schedule + budget guards', () => {
  const auditLogService = { record: jest.fn() } as unknown as AuditLogService;
  const projectAccessResolver = {} as unknown as ProjectAccessResolver;
  const usersService = {} as unknown as UsersService;

  function serviceWith() {
    const create = jest.fn((args: any) =>
      Promise.resolve({ ...BASE_PROJECT, ...args.data }),
    );
    const prisma = {
      $transaction: jest.fn((cb: (tx: unknown) => unknown) =>
        cb({
          projects: { create },
          user_project_roles: { create: jest.fn() },
          project_invitations: { create: jest.fn() },
        }),
      ),
    } as unknown as PrismaService;
    const organizationMembership = {
      isActiveMember: jest.fn().mockResolvedValue(true),
      findActiveMemberIdByEmail: jest.fn().mockResolvedValue('user_client'),
      ensureInvited: jest.fn(),
    } as unknown as OrganizationMembershipService;
    const service = new ProjectsService(
      prisma,
      auditLogService,
      projectAccessResolver,
      organizationMembership,
      usersService,
    );
    return { service, create };
  }

  it('rejects amountPaidInr above totalBudgetInr at creation', async () => {
    const { service } = serviceWith();

    await expect(
      service.create({ ...CREATE_DTO, amountPaidInr: 2_000 }, 'org_1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a startDate without a matching endDate at creation', async () => {
    const { service } = serviceWith();

    await expect(
      service.create({ ...CREATE_DTO, startDate: '2026-01-01' }, 'org_1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('derives daysOnSite/daysRemaining from a provided schedule', async () => {
    const { service, create } = serviceWith();

    await service.create(
      { ...CREATE_DTO, startDate: '2026-01-01', endDate: '2026-01-31' },
      'org_1',
    );

    const [[args]] = create.mock.calls;
    expect(args.data.project_type).toBe('REGULAR');
    expect(args.data.start_date).toEqual(new Date('2026-01-01'));
    expect(args.data.end_date).toEqual(new Date('2026-01-31'));
    expect(args.data.days_on_site + args.data.days_remaining).toBe(30);
  });
});

describe('ProjectsService remove() cascade delete', () => {
  const auditRecord = jest.fn();
  const auditLogService = {
    record: auditRecord,
  } as unknown as AuditLogService;
  const organizationMembership = {} as unknown as OrganizationMembershipService;
  const usersService = {} as unknown as UsersService;

  // Every table with a NoAction FK on projects.id (see prisma/schema.prisma)
  // that remove() must clear before the project row itself can be deleted.
  const CHILD_TABLES = [
    'receipts',
    'payment_intents',
    'payment_milestones',
    'estimate_change_requests',
    'estimate_versions',
    'boq_lines',
    'estimates',
    'design_revisions',
    'design_documents',
    'milestones',
    'planner_sessions',
    'project_team',
    'site_activity_logs',
    'site_cameras',
  ] as const;

  function serviceWith() {
    const deleteManyMocks = Object.fromEntries(
      CHILD_TABLES.map((table) => [
        table,
        jest.fn().mockResolvedValue({ count: 1 }),
      ]),
    ) as Record<(typeof CHILD_TABLES)[number], jest.Mock>;
    const projectsDelete = jest.fn().mockResolvedValue({ ...BASE_PROJECT });
    const prisma = {
      ...Object.fromEntries(
        CHILD_TABLES.map((table) => [
          table,
          { deleteMany: deleteManyMocks[table] },
        ]),
      ),
      projects: { delete: projectsDelete },
      $transaction: jest.fn((ops: unknown[]) => Promise.all(ops)),
    } as unknown as PrismaService;
    const projectAccessResolver = {
      getAccessibleProject: jest.fn().mockResolvedValue({ ...BASE_PROJECT }),
    } as unknown as ProjectAccessResolver;
    const service = new ProjectsService(
      prisma,
      auditLogService,
      projectAccessResolver,
      organizationMembership,
      usersService,
    );
    return { service, deleteManyMocks, projectsDelete };
  }

  it('clears every dependent table before deleting the project row', async () => {
    const { service, deleteManyMocks, projectsDelete } = serviceWith();

    const result = await service.remove('project_1', {} as never, 'user_1');

    for (const table of CHILD_TABLES) {
      expect(deleteManyMocks[table]).toHaveBeenCalledWith({
        where: { project_id: 'project_1' },
      });
    }
    expect(projectsDelete).toHaveBeenCalledWith({
      where: { id: 'project_1' },
    });
    expect(result).toEqual(BASE_PROJECT);
  });

  it('records a project.delete audit log after the cascade', async () => {
    const { service } = serviceWith();

    await service.remove('project_1', {} as never, 'user_1');

    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'user_1',
        action: 'project.delete',
        resourceType: 'projects',
        resourceId: 'project_1',
      }),
    );
  });
});
