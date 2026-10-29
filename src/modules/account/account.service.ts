import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
export type AccountPreferences = {
  inAppNotifications?: boolean;
  analyticsEnabled?: boolean;
};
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
  async exportData(userId: string) {
    // Export only the caller's account data. No tenant roster, project documents,
    // financial rows, prompts belonging to others or authentication secrets.
    const [profile, notifications, sessions, activity] = await Promise.all([
      this.prisma.users.findUnique({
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
      }),
      this.prisma.user_notifications.findMany({
        where: { user_id: userId },
        orderBy: { created_at: 'asc' },
      }),
      this.prisma.user_sessions.findMany({
        where: { user_id: userId },
        select: {
          id: true,
          session_started_at: true,
          session_ended_at: true,
          last_activity_at: true,
          last_page: true,
        },
        orderBy: { created_at: 'asc' },
      }),
      this.prisma.user_activity_events.findMany({
        where: { user_id: userId },
        select: {
          id: true,
          event_type: true,
          page_path: true,
          module_name: true,
          feature_name: true,
          action_name: true,
          created_at: true,
        },
        orderBy: { created_at: 'asc' },
      }),
    ]);
    if (!profile) throw new NotFoundException('Account not found');
    return {
      exportedAt: new Date().toISOString(),
      scope:
        'Own account, preferences, notifications and optional activity. Shared project files, authored work, financial and audit records are excluded.',
      profile,
      notifications,
      sessions,
      activity,
    };
  }
}
