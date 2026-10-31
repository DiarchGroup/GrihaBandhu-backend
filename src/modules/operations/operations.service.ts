import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { privacySafeSignal } from '../../infrastructure/diagnostics/diagnostics';
@Injectable()
export class OperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}
  async readiness(user: AuthenticatedUser) {
    if (!user.isPlatformAdmin && !user.organizationId)
      throw new ForbiddenException('Organization context required');
    const where = user.isPlatformAdmin
      ? {}
      : { organization_id: user.organizationId! };
    const [queued, running, uncertain, failed, oldest] =
      await this.prisma.$transaction(
        [
          this.prisma.planner_jobs.count({
            where: { ...where, status: 'QUEUED' },
          }),
          this.prisma.planner_jobs.count({
            where: { ...where, status: 'RUNNING' },
          }),
          this.prisma.planner_jobs.count({
            where: { ...where, status: 'UNCERTAIN' },
          }),
          this.prisma.planner_jobs.count({
            where: { ...where, status: 'FAILED' },
          }),
          this.prisma.planner_jobs.findFirst({
            where: { ...where, status: 'QUEUED' },
            orderBy: { created_at: 'asc' },
            select: { created_at: true },
          }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
    const oldestQueuedAgeMs = oldest
      ? Math.max(0, Date.now() - oldest.created_at.getTime())
      : null;
    privacySafeSignal('planner_queue_snapshot', {
      count: queued,
      queueAgeMs: oldestQueuedAgeMs ?? 0,
    });
    return {
      checkedAt: new Date().toISOString(),
      scope: user.isPlatformAdmin ? 'platform' : 'organization',
      planner: {
        workerEnabled: this.config.get<boolean>(
          'plannerJobs.workerEnabled',
          true,
        ),
        queued,
        running,
        uncertain,
        failed,
        oldestQueuedAgeMs,
      },
      configuration: {
        ai: this.config.get<string>('openai.apiKey', '').trim()
          ? 'configured_unverified'
          : 'unconfigured',
        storage:
          this.config.get<string>('storage.driver', 'local') === 's3'
            ? 'shared_adapter_configured_unverified'
            : 'local_instance',
        emailSmsDelivery: 'unconfigured',
        onlineCheckout: 'unconfigured',
        cameraStreaming: 'unconfigured',
        contractorDispatch: 'workflow_required',
        fullAccountDeletion: 'retention_required',
      },
      note: 'Configuration presence does not verify external connectivity. This read sends no provider requests, messages or payments.',
    };
  }
}
