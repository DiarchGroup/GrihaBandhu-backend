import { ConfigService } from '@nestjs/config';
import { Logger, NotFoundException } from '@nestjs/common';
import type { Prisma, planner_jobs } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { OrganizationMembershipService } from '../../infrastructure/authorization/organization-membership.service';
import { ProjectRoleResolver } from '../../infrastructure/authorization/project-role-resolver.service';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AiPlannerService } from './ai-planner.service';
import { PlannerJobsService } from './planner-jobs.service';
const scope = { type: 'ORGANIZATION' as const, organizationId: 'org' };
function job(status = 'RUNNING'): planner_jobs {
  return {
    id: 'job',
    organization_id: 'org',
    project_id: 'project',
    user_id: 'owner',
    request_key: 'key',
    input_hash: 'hash',
    kind: 'GENERATE',
    session_id: 'session',
    payload_json: {},
    status,
    lease_token: 'token',
    lease_expires_at: new Date(0),
    attempts: 1,
    result_json: null,
    error_code: status === 'CANCELLED' ? 'closed_by_owner' : null,
    created_at: new Date(0),
    started_at: new Date(0),
    finished_at: null,
  };
}
function fixture() {
  const jobs = {
    findFirst: jest.fn((_args: Prisma.planner_jobsFindFirstArgs) =>
      Promise.resolve(null as planner_jobs | null),
    ),
    findUniqueOrThrow: jest.fn(
      (_args: Prisma.planner_jobsFindUniqueOrThrowArgs) =>
        Promise.resolve(job()),
    ),
    findMany: jest.fn((_args: Prisma.planner_jobsFindManyArgs) =>
      Promise.resolve([] as planner_jobs[]),
    ),
    updateMany: jest.fn((_args: Prisma.planner_jobsUpdateManyArgs) =>
      Promise.resolve({ count: 0 }),
    ),
  };
  const record = jest.fn();
  const tx = { planner_jobs: jobs };
  const prisma = {
    planner_jobs: jobs,
    planner_sessions: { findFirst: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn((callback: (client: typeof tx) => Promise<unknown>) =>
      callback(tx),
    ),
  };
  const planner = { generate: jest.fn(), addDrawing: jest.fn() };
  const service = new PlannerJobsService(
    prisma as unknown as PrismaService,
    {
      getAccessibleProject: jest
        .fn()
        .mockResolvedValue({ organization_id: 'org' }),
    } as unknown as ProjectAccessResolver,
    planner as unknown as AiPlannerService,
    { record } as unknown as AuditLogService,
    {} as NotificationsService,
    new ConfigService(),
    {} as OrganizationMembershipService,
    {} as ProjectRoleResolver,
  );
  return { service, prisma, jobs, planner, record };
}
describe('planner job recovery without provider replay', () => {
  it('expires an owned running lease even when there is no worker, preserving its fence for reconciliation', async () => {
    const logged = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const { service, jobs, planner } = fixture();
    jobs.findFirst.mockResolvedValue(job());
    jobs.updateMany.mockResolvedValue({ count: 1 });
    jobs.findUniqueOrThrow.mockResolvedValue({
      ...job('UNCERTAIN'),
      error_code: 'worker_interrupted',
    });
    const result = await service.get('project', 'job', scope, 'owner');
    expect(result.status).toBe('UNCERTAIN');
    expect(logged).toHaveBeenCalledWith(
      JSON.stringify({
        event: 'planner_job_transition',
        status: 'UNCERTAIN',
        reason: 'lease_expired',
        count: 1,
      }),
    );
    expect(JSON.stringify(logged.mock.calls)).not.toContain('owner');
    logged.mockRestore();
    expect(jobs.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          project_id: 'project',
          organization_id: 'org',
          user_id: 'owner',
          status: 'RUNNING',
        }) as unknown,
        data: { status: 'UNCERTAIN', error_code: 'worker_interrupted' },
      }),
    );
    expect(planner.generate).not.toHaveBeenCalled();
    expect(planner.addDrawing).not.toHaveBeenCalled();
  });
  it('never expires an inaccessible job or renews/replays a still-live lease', async () => {
    const { service, jobs } = fixture();
    jobs.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      ...job(),
      lease_expires_at: new Date(Date.now() + 60_000),
    });
    jobs.findUniqueOrThrow.mockResolvedValue({
      ...job(),
      lease_expires_at: new Date(Date.now() + 60_000),
    });
    await expect(
      service.get('project', 'unknown', scope, 'owner'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.get('project', 'job', scope, 'owner'),
    ).resolves.toMatchObject({ status: 'RUNNING' });
    expect(jobs.updateMany).not.toHaveBeenCalled();
  });
  it('keeps old unfinished work visible alongside bounded recent terminal history', async () => {
    const { service, jobs } = fixture();
    jobs.findMany
      .mockResolvedValueOnce([job('UNCERTAIN')])
      .mockResolvedValueOnce([{ ...job('SUCCEEDED'), id: 'new' }]);
    expect(
      (await service.list('project', scope, 'owner')).map((row) => row.id),
    ).toEqual(['job', 'new']);
    expect(jobs.findMany.mock.calls[0][0]).toMatchObject({
      take: 5,
      where: {
        project_id: 'project',
        organization_id: 'org',
        user_id: 'owner',
        status: { in: ['QUEUED', 'RUNNING', 'UNCERTAIN'] },
      },
    });
    expect(jobs.findMany.mock.calls[1][0]).toMatchObject({
      take: 20,
      where: { status: { notIn: ['QUEUED', 'RUNNING', 'UNCERTAIN'] } },
    });
  });
  it('repeated explicit close returns the saved cancellation without another audit mutation', async () => {
    const { service, jobs, record } = fixture();
    jobs.findFirst.mockResolvedValue(job('CANCELLED'));
    jobs.findUniqueOrThrow.mockResolvedValue(job('CANCELLED'));
    jobs.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.closeUncertain('project', 'job', scope, 'owner'),
    ).resolves.toMatchObject({ status: 'CANCELLED' });
    expect(record).not.toHaveBeenCalled();
  });
  it('deduplicates a completion observed by both bounded history reads', async () => {
    const { service, jobs } = fixture();
    jobs.findMany
      .mockResolvedValueOnce([job('RUNNING')])
      .mockResolvedValueOnce([job('SUCCEEDED')]);
    const rows = await service.list('project', scope, 'owner');
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('SUCCEEDED');
  });
});
