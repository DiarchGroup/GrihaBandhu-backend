import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { notifications, Prisma } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { Channel, dispatchers, RenderedMessage } from './channel-dispatcher';
import { ListNotificationsQueryDto } from './dto/list-notifications.query.dto';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';
import { renderTemplate } from './template-renderer';

export interface EmitNotificationInput {
  organizationId: string;
  recipientUserId: string;
  projectId?: string;
  type: string;
  title: string;
  body: string;
  /** Extra vars for template rendering + deep-link payload persisted on the notification. */
  data?: Record<string, unknown>;
  /** Channels to attempt. IN_APP is always included. Defaults to IN_APP only. */
  channels?: Channel[];
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
  ) {}

  /**
   * Emit a notification: persist the canonical in-app record, then attempt each
   * requested channel (subject to the recipient's preferences), recording one
   * delivery_attempts row per channel.
   *
   * ponytail: synchronous in-request dispatch; move to a queue (bullmq) once real
   * providers land and volume grows. External dispatchers are log-only stubs now.
   */
  async emit(input: EmitNotificationInput): Promise<notifications> {
    const now = new Date().toISOString();
    const notification = await this.prisma.notifications.create({
      data: {
        id: `notif_${randomUUID()}`,
        organization_id: input.organizationId,
        recipient_user_id: input.recipientUserId,
        project_id: input.projectId,
        type: input.type,
        title: input.title,
        body: input.body,
        data_json: this.toJsonValue(input.data),
        read_at: null,
        created_at: now,
      },
    });

    const channels = this.uniqueChannels(input.channels);
    for (const channel of channels) {
      const enabled = await this.isChannelEnabled(
        input.recipientUserId,
        input.type,
        channel,
      );
      if (!enabled) {
        await this.recordAttempt(notification.id, channel, 'SKIPPED');
        continue;
      }

      const rendered = await this.render(input, channel);
      const result = dispatchers[channel](rendered);
      await this.recordAttempt(
        notification.id,
        channel,
        result.status,
        result.providerMessageId,
        result.error,
      );
    }

    return notification;
  }

  listForUser(
    organizationId: string,
    userId: string,
    query: ListNotificationsQueryDto,
  ): Promise<notifications[]> {
    return this.prisma.notifications.findMany({
      where: {
        organization_id: organizationId,
        recipient_user_id: userId,
        ...(query.unreadOnly ? { read_at: null } : {}),
      },
      orderBy: { created_at: 'desc' },
      take: query.limit ?? 50,
    });
  }

  async markRead(
    organizationId: string,
    userId: string,
    id: string,
  ): Promise<notifications> {
    // Scope the update by owner + org so a foreign id simply matches nothing.
    const existing = await this.prisma.notifications.findFirst({
      where: {
        id,
        organization_id: organizationId,
        recipient_user_id: userId,
      },
    });
    if (!existing) {
      throw new NotFoundException(`Notification with id ${id} not found`);
    }
    return this.prisma.notifications.update({
      where: { id },
      data: { read_at: existing.read_at ?? new Date().toISOString() },
    });
  }

  async markAllRead(
    organizationId: string,
    userId: string,
  ): Promise<{ updated: number }> {
    const result = await this.prisma.notifications.updateMany({
      where: {
        organization_id: organizationId,
        recipient_user_id: userId,
        read_at: null,
      },
      data: { read_at: new Date().toISOString() },
    });
    return { updated: result.count };
  }

  getPreferences(organizationId: string, userId: string) {
    return this.prisma.user_notification_preferences.findMany({
      where: { organization_id: organizationId, user_id: userId },
    });
  }

  async setPreferences(
    organizationId: string,
    userId: string,
    dto: UpdatePreferencesDto,
  ) {
    await this.prisma.$transaction(
      dto.preferences.map((pref) =>
        this.prisma.user_notification_preferences.upsert({
          where: {
            user_id_type_channel: {
              user_id: userId,
              type: pref.type,
              channel: pref.channel,
            },
          },
          create: {
            id: `notifpref_${randomUUID()}`,
            user_id: userId,
            organization_id: organizationId,
            type: pref.type,
            channel: pref.channel,
            enabled: pref.enabled,
          },
          update: { enabled: pref.enabled },
        }),
      ),
    );
    await this.auditLogService.record({
      actorUserId: userId,
      organizationId,
      action: 'notification_preferences.update',
      resourceType: 'user_notification_preferences',
      resourceId: userId,
      afterJson: dto.preferences,
    });
    return this.getPreferences(organizationId, userId);
  }

  private uniqueChannels(channels?: Channel[]): Channel[] {
    return [...new Set<Channel>(['IN_APP', ...(channels ?? [])])];
  }

  /** Default-on: absent a preference row, the channel is enabled. Most specific type wins. */
  private async isChannelEnabled(
    userId: string,
    type: string,
    channel: Channel,
  ): Promise<boolean> {
    const rows = await this.prisma.user_notification_preferences.findMany({
      where: { user_id: userId, channel, type: { in: [type, '*'] } },
    });
    const specific = rows.find((r) => r.type === type);
    const fallback = rows.find((r) => r.type === '*');
    return (specific ?? fallback)?.enabled ?? true;
  }

  /** Template override (org → system default) with fallback to the passed title/body. */
  private async render(
    input: EmitNotificationInput,
    channel: Channel,
  ): Promise<RenderedMessage> {
    const template = await this.prisma.notification_templates.findFirst({
      where: {
        type: input.type,
        channel,
        is_active: true,
        OR: [
          { organization_id: input.organizationId },
          { organization_id: null },
        ],
      },
      // Non-null organization_id (the org override) sorts before null (the default).
      orderBy: { organization_id: 'desc' },
    });
    const vars = { title: input.title, body: input.body, ...input.data };
    return {
      channel,
      recipientUserId: input.recipientUserId,
      subject: template?.subject ?? input.title,
      body: template
        ? renderTemplate(template.body_template, vars)
        : input.body,
    };
  }

  private recordAttempt(
    notificationId: string,
    channel: Channel,
    status: 'SENT' | 'FAILED' | 'SKIPPED',
    providerMessageId?: string,
    error?: string,
  ): Promise<unknown> {
    return this.prisma.delivery_attempts.create({
      data: {
        id: `delivery_${randomUUID()}`,
        notification_id: notificationId,
        channel,
        status,
        provider_message_id: providerMessageId,
        error,
        attempted_at: new Date().toISOString(),
      },
    });
  }

  private toJsonValue(value: unknown): Prisma.InputJsonValue | undefined {
    if (value === undefined) {
      return undefined;
    }
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }
}
