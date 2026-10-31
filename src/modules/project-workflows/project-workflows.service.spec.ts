import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ProjectWorkflowsService } from './project-workflows.service';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import type { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import type { EffectiveAccessResolver } from '../../infrastructure/authorization/effective-access-resolver.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { PERMISSIONS } from '../../common/constants/permissions';
const user = {
  id: 'owner',
  organizationId: 'org',
  orgPermissions: [],
  orgRoles: ['member'],
  roles: [],
  email: 'owner@fixture.example',
  isPlatformAdmin: false,
} as AuthenticatedUser;
function setup(permissions: string[]) {
  const findMany = jest
    .fn<Promise<unknown[]>, [{ where: unknown }]>()
    .mockResolvedValue([]);
  const findFirst = jest
    .fn<Promise<null>, [{ where: unknown }]>()
    .mockResolvedValue(null);
  const client = {
    project_proposals: { findMany, findFirst },
    estimate_versions: { findMany: jest.fn().mockResolvedValue([]) },
    user_project_roles: { findFirst: jest.fn().mockResolvedValue(null) },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  const prisma = {
    ...client,
    $transaction: jest.fn((run: (tx: typeof client) => Promise<unknown>) =>
      run(client),
    ),
  };
  const access = {
    getAccessibleProject: jest
      .fn()
      .mockResolvedValue({ id: 'project', organization_id: 'org' }),
  };
  const effective = {
    hasProjectPermission: jest.fn(
      (_user: unknown, _project: string, required: string[]) =>
        Promise.resolve(required.some((p) => permissions.includes(p))),
    ),
  };
  const service = new ProjectWorkflowsService(
    prisma as unknown as PrismaService,
    access as unknown as ProjectAccessResolver,
    { record: jest.fn() } as unknown as AuditLogService,
    effective as unknown as EffectiveAccessResolver,
  );
  return { service, prisma, access, effective, findMany, findFirst };
}
describe('workflow visibility and authority', () => {
  it('requires both editor and estimate permissions for staff publication paths, despite existing OR resolver semantics', async () => {
    const { service, prisma } = setup([
      PERMISSIONS.BOQ_CREATE_ESTIMATE,
      PERMISSIONS.BOQ_VIEW,
    ]);
    await expect(
      service.proposalSources('project', user),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('keeps unissued and withdrawn proposal content out of homeowner list and cursor lookup', async () => {
    const { service, findMany, findFirst } = setup([PERMISSIONS.BOQ_VIEW]);
    await expect(service.proposals('project', user)).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    expect(findMany).toHaveBeenCalledWith({
      where: {
        project_id: 'project',
        organization_id: 'org',
        status: { notIn: ['DRAFT', 'WITHDRAWN'] },
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: 21,
    });
    await expect(
      service.proposals('project', user, 'draft-id'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: 'draft-id',
        project_id: 'project',
        organization_id: 'org',
        status: { notIn: ['DRAFT', 'WITHDRAWN'] },
      },
    });
  });
  it('staff with a broad approval permission cannot masquerade as the homeowner', async () => {
    const { service } = setup([
      PERMISSIONS.ESTIMATE_APPROVE,
      PERMISSIONS.PROJECT_EDIT,
      PERMISSIONS.BOQ_CREATE_ESTIMATE,
    ]);
    await expect(
      service.decideProposal('project', 'proposal', user, {
        expectedRevision: 0,
        status: 'ACCEPTED',
        note: 'Staff attempt',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('franchise operator reads repeat platform identity checks inside the service', async () => {
    const { service } = setup([]);
    await expect(service.franchiseReviews(user)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.franchiseFunnel(user)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
