import { ConflictException, NotFoundException } from '@nestjs/common';

import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

import { MilestonesService } from './milestones.service';

const SCOPE = { type: 'ALL' as const };

describe('MilestonesService', () => {
  it('returns 404 when a milestone does not belong to the requested project', async () => {
    const milestoneFindFirst = jest.fn().mockResolvedValue(null);

    const prisma = {
      milestones: {
        findFirst: milestoneFindFirst,
      },
    } as unknown as PrismaService;

    const projectAccessResolver = {
      getAccessibleProject: jest.fn().mockResolvedValue({
        id: 'project_B',
        organization_id: 'org_1',
      }),
    } as unknown as ProjectAccessResolver;

    const auditLogService = {
      record: jest.fn(),
    } as unknown as AuditLogService;

    const service = new MilestonesService(
      prisma,
      projectAccessResolver,
      auditLogService,
    );

    await expect(
      service.findOne('project_B', 'milestone_from_project_A', SCOPE),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(milestoneFindFirst).toHaveBeenCalledWith({
      where: {
        id: 'milestone_from_project_A',
        project_id: 'project_B',
      },
    });
  });

  it('rejects a duplicate title in the same project with 409', async () => {
    const queryRaw = jest
      .fn()
      .mockResolvedValueOnce([]) // request-key lock
      .mockResolvedValueOnce([]) // title lock
      .mockResolvedValueOnce([{ id: 'milestone_existing' }]);
    const create = jest.fn();
    const tx = {
      $queryRaw: queryRaw,
      milestones: { findUnique: jest.fn().mockResolvedValue(null), create },
    };
    const prisma = {
      $transaction: (cb: (t: typeof tx) => unknown) => cb(tx),
    } as unknown as PrismaService;
    const projectAccessResolver = {
      getAccessibleProject: jest
        .fn()
        .mockResolvedValue({ id: 'project_A', organization_id: 'org_1' }),
    } as unknown as ProjectAccessResolver;
    const service = new MilestonesService(prisma, projectAccessResolver, {
      record: jest.fn(),
    } as unknown as AuditLogService);

    await expect(
      service.create('project_A', SCOPE, {
        title: ' foundation work ',
        date_label: '01 Oct 2026',
        status: 'Pending',
        sort_order: 1,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
  });
});
