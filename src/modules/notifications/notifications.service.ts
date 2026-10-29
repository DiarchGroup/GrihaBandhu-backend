import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}

  async publish(
    tx: Pick<PrismaService, 'users' | 'user_notifications' | '$queryRaw'>,
    input: {
      userId: string;
      eventKey: string;
      category: string;
      title: string;
      body: string;
      resourcePath: string;
    },
  ) {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${input.userId} FOR UPDATE`;
    const user = await tx.users.findUnique({
      where: { id: input.userId },
      select: { in_app_notifications: true },
    });
    if (!user?.in_app_notifications) return;
    await tx.user_notifications.upsert({
      where: {
        user_id_event_key: { user_id: input.userId, event_key: input.eventKey },
      },
      update: {},
      create: {
        id: randomUUID(),
        user_id: input.userId,
        event_key: input.eventKey,
        category: input.category,
        title: input.title,
        body: input.body,
        resource_path: input.resourcePath,
      },
    });
  }

  async list(userId: string, before?: string) {
    const cursor = before
      ? await this.prisma.user_notifications.findFirst({
          where: { id: before, user_id: userId },
        })
      : null;
    if (before && !cursor)
      throw new NotFoundException('Notification cursor not found');
    const [items, unread] = await Promise.all([
      this.prisma.user_notifications.findMany({
        where: {
          user_id: userId,
          ...(cursor
            ? {
                OR: [
                  { created_at: { lt: cursor.created_at } },
                  { created_at: cursor.created_at, id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: 50,
      }),
      this.prisma.user_notifications.count({
        where: { user_id: userId, read_at: null },
      }),
    ]);
    return {
      items,
      unread,
      nextBefore: items.length === 50 ? items[49].id : null,
    };
  }

  async markRead(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`notification-read:${id}`}))::text`;
      const row = await tx.user_notifications.findFirst({
        where: { id, user_id: userId },
      });
      if (!row) throw new NotFoundException('Notification not found');
      if (row.read_at) return row;
      const updated = await tx.user_notifications.update({
        where: { id, user_id: userId },
        data: { read_at: new Date() },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'notification.read',
          resourceType: 'user_notifications',
          resourceId: id,
        },
        tx,
      );
      return updated;
    });
  }
}
