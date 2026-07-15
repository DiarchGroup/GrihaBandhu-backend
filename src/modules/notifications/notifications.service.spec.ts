import { Test } from '@nestjs/testing';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { NotificationsService } from './notifications.service';
import { renderTemplate } from './template-renderer';

describe('renderTemplate', () => {
  it('interpolates {{vars}} and leaves unknown placeholders intact', () => {
    expect(
      renderTemplate('Hi {{name}}, due {{amount}}', { name: 'Ravi' }),
    ).toBe('Hi Ravi, due {{amount}}');
  });
});

describe('NotificationsService.emit', () => {
  let service: NotificationsService;
  let prisma: {
    notifications: { create: jest.Mock };
    delivery_attempts: { create: jest.Mock };
    notification_templates: { findFirst: jest.Mock };
    user_notification_preferences: { findMany: jest.Mock };
  };

  const baseInput = {
    organizationId: 'org_1',
    recipientUserId: 'user_1',
    type: 'payment.due',
    title: 'Payment due',
    body: 'Your milestone payment is due',
  };

  beforeEach(async () => {
    prisma = {
      notifications: {
        create: jest.fn().mockResolvedValue({ id: 'notif_1' }),
      },
      delivery_attempts: { create: jest.fn().mockResolvedValue({}) },
      notification_templates: { findFirst: jest.fn().mockResolvedValue(null) },
      user_notification_preferences: { findMany: jest.fn() },
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuditLogService, useValue: { record: jest.fn() } },
      ],
    }).compile();

    service = moduleRef.get(NotificationsService);
  });

  it('creates the notification and one delivery attempt per channel', async () => {
    prisma.user_notification_preferences.findMany.mockResolvedValue([]);

    await service.emit({ ...baseInput, channels: ['EMAIL'] });

    expect(prisma.notifications.create).toHaveBeenCalledTimes(1);
    // IN_APP is always added, plus the requested EMAIL.
    expect(prisma.delivery_attempts.create).toHaveBeenCalledTimes(2);
    const statuses = attemptCalls().map((c) => c.data.status);
    expect(statuses).toEqual(['SENT', 'SENT']);
  });

  it('records SKIPPED when the recipient disabled the channel', async () => {
    prisma.user_notification_preferences.findMany.mockImplementation(
      ({ where }: { where: { channel: string } }) =>
        where.channel === 'EMAIL'
          ? [{ type: 'payment.due', channel: 'EMAIL', enabled: false }]
          : [],
    );

    await service.emit({ ...baseInput, channels: ['EMAIL'] });

    const byChannel = Object.fromEntries(
      attemptCalls().map((c) => [c.data.channel, c.data.status]),
    );
    expect(byChannel).toEqual({ IN_APP: 'SENT', EMAIL: 'SKIPPED' });
  });

  interface AttemptArg {
    data: { channel: string; status: string };
  }
  function attemptCalls(): AttemptArg[] {
    return (prisma.delivery_attempts.create.mock.calls as unknown[][]).map(
      (call) => call[0] as AttemptArg,
    );
  }
});
