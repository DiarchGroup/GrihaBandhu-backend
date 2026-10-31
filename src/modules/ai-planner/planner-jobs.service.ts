import { privacySafeSignal } from '../../infrastructure/diagnostics/diagnostics';
import { OrganizationMembershipService } from '../../infrastructure/authorization/organization-membership.service';
import { ProjectRoleResolver } from '../../infrastructure/authorization/project-role-resolver.service';
import { PERMISSIONS } from '../../common/constants/permissions';
import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, type planner_jobs } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import type { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { NotificationsService } from '../notifications/notifications.service';
import { AiPlannerService } from './ai-planner.service';
import { GenerateJobDto, DrawingJobDto } from './dto/planner-job.dto';
import type { PlannerPreferencesDto } from './dto/planner-preferences.dto';
import type { CreatePlannerDrawingDto } from './dto/create-planner-drawing.dto';
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonical(item)]),
    );
  return value;
}
const LEASE_MS = 15 * 60_000;
const UNFINISHED = ['QUEUED', 'RUNNING', 'UNCERTAIN'];
const MAX_UNFINISHED = 5;
export type PlannerJobContext = { id: string; token: string };
const publicJob = (job: planner_jobs) => ({
  id: job.id,
  projectId: job.project_id,
  sessionId: job.session_id,
  kind: job.kind,
  status: job.status,
  result: job.result_json,
  errorCode: job.error_code,
  createdAt: job.created_at,
  finishedAt: job.finished_at,
  preferences: job.kind === 'GENERATE' ? job.payload_json : null,
});
@Injectable()
export class PlannerJobsService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;
  private stopped = false;
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ProjectAccessResolver,
    private readonly planner: AiPlannerService,
    private readonly audit: AuditLogService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
    private readonly membership: OrganizationMembershipService,
    private readonly projectRoles: ProjectRoleResolver,
  ) {}
  onModuleInit() {
    if (this.config.get<boolean>('plannerJobs.workerEnabled', true)) {
      this.timer = setInterval(() => {
        void this.pollOnce().catch(() =>
          privacySafeSignal('planner_poll_unavailable', {
            reason: 'persistence_unavailable',
          }),
        );
      }, 2000);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
  }
  async enqueue(
    projectId: string,
    scope: ProjectAccessScope,
    dto: GenerateJobDto | DrawingJobDto,
    kind: 'GENERATE' | 'DRAWING',
    userId: string,
  ) {
    const project = await this.access.getAccessibleProject(projectId, scope);
    const { requestKey, ...input } = dto;
    const hash = createHash('sha256')
      .update(JSON.stringify(canonical({ kind, input })))
      .digest('hex');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`planner-enqueue:${projectId}`}))::text`;
      const existing = await tx.planner_jobs.findUnique({
        where: {
          project_id_user_id_request_key: {
            project_id: projectId,
            user_id: userId,
            request_key: requestKey,
          },
        },
      });
      if (existing) {
        if (existing.input_hash !== hash)
          throw new ConflictException(
            'This job key was already used for different preferences',
          );
        return publicJob(existing);
      }
      if (
        (await tx.planner_jobs.count({
          where: {
            project_id: projectId,
            user_id: userId,
            status: { in: UNFINISHED },
          },
        })) >= MAX_UNFINISHED
      )
        throw new ConflictException(
          'Check or close existing planner jobs before starting more work',
        );
      let sessionId = input.sessionId;
      if (sessionId) {
        const session = await tx.planner_sessions.findFirst({
          where: { id: sessionId, project_id: projectId },
        });
        if (!session) throw new NotFoundException('Planner session not found');
        if (
          await tx.planner_jobs.count({
            where: {
              project_id: projectId,
              session_id: sessionId,
              status: { in: UNFINISHED },
            },
          })
        )
          throw new ConflictException(
            'This planner session already has unfinished work. Check its job before regenerating.',
          );
      } else {
        if (kind === 'DRAWING')
          throw new BadRequestException(
            'A drawing requires a saved planner session',
          );
        sessionId = `planner_${randomUUID()}`;
        await tx.planner_sessions.create({
          data: {
            id: sessionId,
            project_id: projectId,
            preferences_json: '{}',
            result_json: '{}',
            created_at: new Date().toISOString(),
          },
        });
      }
      const created = await tx.planner_jobs.create({
        data: {
          id: randomUUID(),
          organization_id: project.organization_id,
          project_id: projectId,
          user_id: userId,
          request_key: requestKey,
          input_hash: hash,
          kind,
          session_id: sessionId,
          payload_json: { ...input, sessionId } as Prisma.InputJsonValue,
        },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          organizationId: project.organization_id,
          projectId,
          action: 'planner_job.enqueue',
          resourceType: 'planner_jobs',
          resourceId: created.id,
          afterJson: { kind, sessionId },
        },
        tx,
      );
      return publicJob(created);
    });
  }
  async list(projectId: string, scope: ProjectAccessScope, userId: string) {
    const project = await this.access.getAccessibleProject(projectId, scope);
    const where = {
      project_id: projectId,
      organization_id: project.organization_id,
      user_id: userId,
    };
    // An old unfinished job must remain visible even after many newer jobs
    // finish, because it still consumes the caller's bounded unfinished quota.
    const [unfinished, recent] = await Promise.all([
      this.prisma.planner_jobs.findMany({
        where: { ...where, status: { in: UNFINISHED } },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: MAX_UNFINISHED,
      }),
      this.prisma.planner_jobs.findMany({
        where: { ...where, status: { notIn: UNFINISHED } },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: 20,
      }),
    ]);
    // The two bounded reads can straddle a completion; prefer the terminal
    // snapshot and never return duplicate IDs to the client.
    return [
      ...new Map(
        [...unfinished, ...recent].map((row) => [row.id, row]),
      ).values(),
    ].map(publicJob);
  }

  async get(
    projectId: string,
    id: string,
    scope: ProjectAccessScope,
    userId: string,
  ) {
    const project = await this.access.getAccessibleProject(projectId, scope);
    let row = await this.prisma.planner_jobs.findFirst({
      where: {
        id,
        project_id: projectId,
        organization_id: project.organization_id,
        user_id: userId,
      },
    });
    if (!row) throw new NotFoundException('Planner job not found');
    if (
      row.status === 'RUNNING' &&
      row.lease_expires_at &&
      row.lease_expires_at < new Date()
    ) {
      // Recovery cannot depend on another worker being online. The token is
      // retained to allow persisted output to reconcile, never to replay a call.
      const expired = await this.prisma.planner_jobs.updateMany({
        where: {
          id,
          project_id: projectId,
          organization_id: project.organization_id,
          user_id: userId,
          status: 'RUNNING',
          lease_expires_at: { lt: new Date() },
        },
        data: { status: 'UNCERTAIN', error_code: 'worker_interrupted' },
      });
      if (expired.count)
        privacySafeSignal('planner_job_transition', {
          status: 'UNCERTAIN',
          reason: 'lease_expired',
          count: expired.count,
        });
      row = await this.prisma.planner_jobs.findUniqueOrThrow({ where: { id } });
    }
    if (['RUNNING', 'UNCERTAIN'].includes(row.status))
      await this.reconcile(row);
    return publicJob(
      await this.prisma.planner_jobs.findUniqueOrThrow({ where: { id } }),
    );
  }
  async closeUncertain(
    projectId: string,
    id: string,
    scope: ProjectAccessScope,
    userId: string,
  ) {
    await this.get(projectId, id, scope, userId);
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.planner_jobs.updateMany({
        where: {
          id,
          project_id: projectId,
          user_id: userId,
          status: { in: ['UNCERTAIN', 'QUEUED'] },
        },
        data: {
          status: 'CANCELLED',
          lease_token: null,
          lease_expires_at: null,
          finished_at: new Date(),
          error_code: 'closed_by_owner',
        },
      });
      if (!changed.count) {
        const existing = await tx.planner_jobs.findFirst({
          where: { id, project_id: projectId, user_id: userId },
        });
        if (
          existing?.status === 'CANCELLED' &&
          existing.error_code === 'closed_by_owner'
        )
          return publicJob(existing);
        throw new ConflictException(
          'Only queued or uncertain work can be closed. Running provider work cannot be cancelled.',
        );
      }
      await this.audit.record(
        {
          actorUserId: userId,
          projectId,
          action: 'planner_job.close',
          resourceType: 'planner_jobs',
          resourceId: id,
        },
        tx,
      );
      return publicJob(
        await tx.planner_jobs.findUniqueOrThrow({ where: { id } }),
      );
    });
  }
  private async finish(row: planner_jobs, result: Prisma.InputJsonValue) {
    const completed = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.planner_jobs.updateMany({
        where: {
          id: row.id,
          lease_token: row.lease_token,
          status: { in: ['RUNNING', 'UNCERTAIN'] },
        },
        data: {
          status: 'SUCCEEDED',
          result_json: result,
          error_code: null,
          finished_at: new Date(),
          lease_expires_at: null,
        },
      });
      if (!changed.count) return false;
      await this.audit.record(
        {
          actorUserId: row.user_id,
          organizationId: row.organization_id,
          projectId: row.project_id,
          action: 'planner_job.complete',
          resourceType: 'planner_jobs',
          resourceId: row.id,
        },
        tx,
      );
      await this.notifications.publish(tx, {
        userId: row.user_id,
        eventKey: `planner-job:${row.id}`,
        category: 'planner_job',
        title: 'Planner work saved',
        body:
          row.kind === 'GENERATE'
            ? 'Your home plan is saved. Open the planner to review its drawings and any missing floors.'
            : 'Your requested drawing is saved.',
        resourcePath: `/account-planner?project=${encodeURIComponent(row.project_id)}`,
      });
      return true;
    });
    if (completed)
      privacySafeSignal('planner_job_transition', { status: 'SUCCEEDED' });
  }
  private async reconcile(row: planner_jobs) {
    const scope: ProjectAccessScope = {
      type: 'ORGANIZATION',
      organizationId: row.organization_id,
    };
    if (row.kind === 'GENERATE') {
      const session = await this.prisma.planner_sessions.findFirst({
        where: {
          id: row.session_id,
          project_id: row.project_id,
          last_job_id: row.id,
        },
      });
      // While a worker owns a live lease it may still be rendering floors. Only
      // recover partial persisted work after an interrupted/expired worker.
      if (
        session &&
        (row.status === 'UNCERTAIN' ||
          (row.lease_expires_at && row.lease_expires_at < new Date()))
      ) {
        const detail = await this.planner.getSession(
          row.project_id,
          row.session_id,
          scope,
        );
        if (detail.plan)
          await this.finish(row, {
            sessionId: row.session_id,
            result: detail.plan,
          } as unknown as Prisma.InputJsonValue);
      }
    } else {
      const image = await this.prisma.planner_images.findFirst({
        where: { session_id: row.session_id, job_id: row.id },
      });
      if (image)
        await this.finish(row, {
          id: image.id,
          floor: image.floor,
          drawingType: image.drawing_type,
          url: `/api/v1/projects/${encodeURIComponent(row.project_id)}/ai-planner/images/${encodeURIComponent(image.id)}`,
          contentType: image.content_type,
          bytes: image.bytes,
        });
    }
  }
  async pollOnce() {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      const expired = await this.prisma.planner_jobs.updateMany({
        where: { status: 'RUNNING', lease_expires_at: { lt: new Date() } },
        data: { status: 'UNCERTAIN', error_code: 'worker_interrupted' },
      });
      if (expired.count)
        privacySafeSignal('planner_job_transition', {
          status: 'UNCERTAIN',
          reason: 'lease_expired',
          count: expired.count,
        });
      const row = await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM planner_jobs WHERE status = 'QUEUED' AND (lease_expires_at IS NULL OR lease_expires_at < NOW()) ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`;
        if (!rows.length) return null;
        return tx.planner_jobs.update({
          where: { id: rows[0].id, status: 'QUEUED' },
          data: {
            status: 'RUNNING',
            attempts: { increment: 1 },
            lease_token: randomUUID(),
            lease_expires_at: new Date(Date.now() + LEASE_MS),
            started_at: new Date(),
          },
        });
      });
      if (!row) return;
      privacySafeSignal('planner_job_claimed', {
        status: 'RUNNING',
        kind: row.kind === 'GENERATE' ? 'GENERATE' : 'DRAWING',
        queueAgeMs: Math.max(0, Date.now() - row.created_at.getTime()),
        attempts: row.attempts,
      });
      const heartbeat = setInterval(() => {
        void this.prisma.planner_jobs
          .updateMany({
            where: {
              id: row.id,
              lease_token: row.lease_token,
              status: 'RUNNING',
            },
            data: { lease_expires_at: new Date(Date.now() + LEASE_MS) },
          })
          .catch(() =>
            privacySafeSignal('planner_heartbeat_unavailable', {
              reason: 'persistence_unavailable',
            }),
          );
      }, 20_000);
      heartbeat.unref();
      try {
        const scope: ProjectAccessScope = {
          type: 'ORGANIZATION',
          organizationId: row.organization_id,
        };
        await this.access.getAccessibleProject(row.project_id, scope);
        let allowed: boolean;
        try {
          const [permissions, platformAdmin] = await Promise.all([
            this.projectRoles.resolvePermissions(row.user_id, row.project_id),
            this.prisma.platform_admins.findFirst({
              where: { user_id: row.user_id, revoked_at: null },
            }),
          ]);
          allowed =
            !!platformAdmin ||
            permissions.includes(PERMISSIONS.PROJECT_VIEW) ||
            (await this.membership.hasPermission(
              row.user_id,
              row.organization_id,
              PERMISSIONS.PROJECT_CREATE,
            ));
        } catch {
          // No provider call has begun, so retrying this authorization lookup
          // after a delay cannot duplicate provider work or charges.
          await this.prisma.planner_jobs.updateMany({
            where: {
              id: row.id,
              status: 'RUNNING',
              lease_token: row.lease_token,
            },
            data: {
              status: 'QUEUED',
              lease_token: null,
              lease_expires_at: new Date(Date.now() + 30_000),
              error_code: 'authorization_unavailable',
            },
          });
          privacySafeSignal('planner_job_transition', {
            status: 'QUEUED',
            reason: 'authorization_unavailable',
          });
          return;
        }
        if (!allowed)
          throw new ForbiddenException(
            'Planner permission was revoked before execution',
          );
        if (
          !(await this.prisma.planner_jobs.findFirst({
            where: {
              id: row.id,
              status: 'RUNNING',
              lease_token: row.lease_token,
            },
          }))
        )
          return;
        const context = { id: row.id, token: row.lease_token! };
        let result: unknown;
        if (row.kind === 'GENERATE') {
          const dto = row.payload_json as unknown as PlannerPreferencesDto;
          const generated = await this.planner.generate(
            row.project_id,
            scope,
            dto,
            row.user_id,
            context,
          );
          for (const floor of generated.result.floors) {
            if (
              !(await this.prisma.planner_jobs.findFirst({
                where: {
                  id: row.id,
                  status: { in: ['RUNNING', 'UNCERTAIN'] },
                  lease_token: row.lease_token,
                },
              }))
            )
              break;
            if (dto.keepFloors?.includes(floor)) continue;
            try {
              await this.planner.addDrawing(
                row.project_id,
                scope,
                { sessionId: row.session_id, floor, drawingType: 'floor-plan' },
                row.user_id,
                context,
              );
            } catch {
              privacySafeSignal('planner_drawing_incomplete', {
                reason: 'provider_or_persistence_uncertain',
              });
              /* Saved text and any successful floors stay recoverable. */
            }
          }
          const detail = await this.planner.getSession(
            row.project_id,
            row.session_id,
            scope,
          );
          result = { sessionId: row.session_id, result: detail.plan };
        } else
          result = await this.planner.addDrawing(
            row.project_id,
            scope,
            row.payload_json as unknown as CreatePlannerDrawingDto,
            row.user_id,
            context,
          );
        await this.finish(row, result as Prisma.InputJsonValue);
      } catch (error) {
        const knownFailure =
          error instanceof BadRequestException ||
          error instanceof NotFoundException ||
          error instanceof ForbiddenException;
        const changed = await this.prisma.planner_jobs.updateMany({
          where: {
            id: row.id,
            status: 'RUNNING',
            lease_token: row.lease_token,
          },
          data: {
            status: knownFailure ? 'FAILED' : 'UNCERTAIN',
            error_code: knownFailure
              ? 'invalid_or_unavailable_input'
              : 'provider_or_persistence_uncertain',
            finished_at: knownFailure ? new Date() : null,
            lease_expires_at: null,
          },
        });
        if (changed.count)
          privacySafeSignal('planner_job_transition', {
            status: knownFailure ? 'FAILED' : 'UNCERTAIN',
            reason: knownFailure
              ? 'invalid_or_unavailable_input'
              : 'provider_or_persistence_uncertain',
            count: changed.count,
          });
      } finally {
        clearInterval(heartbeat);
      }
    } finally {
      this.busy = false;
    }
  }
}
