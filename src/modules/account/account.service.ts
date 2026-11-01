import type { Response } from 'express';
import { Readable } from 'node:stream';
import { Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { privacySafeSignal } from '../../infrastructure/diagnostics/diagnostics';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
export type AccountPreferences = {
  inAppNotifications?: boolean;
  analyticsEnabled?: boolean;
};
export const ACCOUNT_EXPORT_PAGE_SIZE = 200;

@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}
  async preferences(userId: string) {
    const row = await this.prisma.users.findUnique({
      where: { id: userId },
      select: { in_app_notifications: true, analytics_enabled: true },
    });
    if (!row) throw new NotFoundException('Account not found');
    return {
      inAppNotifications: row.in_app_notifications,
      analyticsEnabled: row.analytics_enabled,
    };
  }
  async update(userId: string, data: AccountPreferences) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`activity:${userId}`}))::text`;
      const updated = await tx.users.update({
        where: { id: userId },
        data: {
          ...(data.inAppNotifications === undefined
            ? {}
            : { in_app_notifications: data.inAppNotifications }),
          ...(data.analyticsEnabled === undefined
            ? {}
            : { analytics_enabled: data.analyticsEnabled }),
        },
      });
      if (data.analyticsEnabled === false)
        await tx.user_sessions.updateMany({
          where: { user_id: userId, is_active: true },
          data: {
            is_active: false,
            ended_reason: 'privacy_opt_out',
            session_ended_at: new Date(),
          },
        });
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'account.preferences',
          resourceType: 'users',
          resourceId: userId,
          afterJson: data,
        },
        tx,
      );
      return {
        inAppNotifications: updated.in_app_notifications,
        analyticsEnabled: updated.analytics_enabled,
      };
    });
  }
  async clearActivity(userId: string) {
    return this.prisma.$transaction(async (tx) => {
      // Serialize with telemetry writes to make opt-out/clear deterministic.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`activity:${userId}`}))::text`;
      const events = await tx.user_activity_events.deleteMany({
        where: { user_id: userId },
      });
      const sessions = await tx.user_sessions.deleteMany({
        where: { user_id: userId },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'account.clear_activity',
          resourceType: 'users',
          resourceId: userId,
          afterJson: { events: events.count, sessions: sessions.count },
        },
        tx,
      );
      return { deletedEvents: events.count, deletedSessions: sessions.count };
    });
  }
  async exportData(userId: string): Promise<StreamableFile> {
    const cutoff = new Date();
    // Validate the caller before starting the response. Never materialize an
    // entire account history or include authentication/shared project records.
    const profile = await this.prisma.users.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        created_at: true,
        skip_landing_page: true,
        in_app_notifications: true,
        analytics_enabled: true,
      },
    });
    if (!profile) throw new NotFoundException('Account not found');
    let failed = false;
    let complete = false;
    const reportFailure = () => {
      if (failed) return;
      failed = true;
      privacySafeSignal('account_export_failed', {});
    };
    const stream = Readable.from(
      this.exportChunks(userId, cutoff, profile, reportFailure),
      {
        objectMode: false,
        highWaterMark: 16 * 1024,
      },
    );
    stream.once('end', () => {
      complete = true;
    });
    stream.once('close', () => {
      if (!complete && !failed)
        privacySafeSignal('account_export_cancelled', {});
    });
    return new StreamableFile(stream, {
      type: 'application/json; charset=utf-8',
    })
      .setErrorHandler((_error, response) => {
        // An incomplete download must fail at the transport boundary instead
        // of ending a truncated JSON document with an apparent success.
        (response as unknown as Pick<Response, 'destroy'>).destroy();
      })
      .setErrorLogger(reportFailure);
  }

  private async *exportChunks(
    userId: string,
    cutoff: Date,
    profile: object,
    reportFailure: () => void,
  ) {
    try {
      yield JSON.stringify({
        exportedAt: cutoff.toISOString(),
        scope:
          'Own account, preferences, notifications, optional activity and erasure-review requests. Shared project files, authored work, financial and audit records are excluded.',
        consistency:
          'History includes records created by the export start time. Changes or deletions during the download may be reflected; this is not a transaction snapshot.',
        profile,
      }).slice(0, -1);
      for (const collection of [
        'notifications',
        'sessions',
        'activity',
        'erasureRequests',
      ] as const) {
        yield `,"${collection}":[`;
        let after: string | undefined;
        let first = true;
        for (;;) {
          const where = {
            user_id: userId,
            created_at: { lte: cutoff },
            ...(after ? { id: { gt: after } } : {}),
          };
          const pageOptions = {
            where,
            orderBy: { id: 'asc' as const },
            take: ACCOUNT_EXPORT_PAGE_SIZE,
          };
          const rows =
            collection === 'notifications'
              ? await this.prisma.user_notifications.findMany({
                  ...pageOptions,
                  select: {
                    id: true,
                    created_at: true,
                    category: true,
                    title: true,
                    body: true,
                    resource_path: true,
                    read_at: true,
                  },
                })
              : collection === 'sessions'
                ? await this.prisma.user_sessions.findMany({
                    ...pageOptions,
                    select: {
                      id: true,
                      created_at: true,
                      session_started_at: true,
                      session_ended_at: true,
                      last_activity_at: true,
                      last_page: true,
                    },
                  })
                : collection === 'activity'
                  ? await this.prisma.user_activity_events.findMany({
                      ...pageOptions,
                      select: {
                        id: true,
                        created_at: true,
                        event_type: true,
                        page_path: true,
                        module_name: true,
                        feature_name: true,
                        action_name: true,
                      },
                    })
                  : await this.prisma.account_erasure_requests.findMany({
                      ...pageOptions,
                      select: {
                        id: true,
                        created_at: true,
                        updated_at: true,
                        status: true,
                        reason: true,
                        revision: true,
                        reviewed_at: true,
                        review_note: true,
                      },
                    });
          for (const row of rows) {
            yield `${first ? '' : ','}${JSON.stringify(row)}`;
            first = false;
          }
          if (rows.length < ACCOUNT_EXPORT_PAGE_SIZE) break;
          const last = rows[rows.length - 1];
          after = last.id;
        }
        yield ']';
      }
      // Consumers can distinguish a complete export from any partial file.
      yield `,"completedAt":${JSON.stringify(new Date().toISOString())},"complete":true}`;
    } catch {
      reportFailure();
      throw new Error(
        'Account export could not complete. Please download it again.',
      );
    }
  }
}
