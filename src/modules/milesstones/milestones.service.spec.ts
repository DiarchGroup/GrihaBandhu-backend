
import { NotFoundException } from '@nestjs/common';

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
      service.findOne(
        'project_B',
        'milestone_from_project_A',
        SCOPE,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(milestoneFindFirst).toHaveBeenCalledWith({
      where: {
        id: 'milestone_from_project_A',
        project_id: 'project_B',
      },
    });
  });
});
