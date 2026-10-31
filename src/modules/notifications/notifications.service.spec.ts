import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { NotificationsService } from './notifications.service';
describe('private inbox precision-safe cursor', () => {
  it('keeps timestamp comparisons inside PostgreSQL after verifying cursor ownership', async () => {
    const findFirst = jest.fn().mockResolvedValue({
      id: 'cursor',
      created_at: new Date('2026-10-01T12:00:00Z'),
    });
    const findMany = jest.fn().mockResolvedValue([]);
    const service = new NotificationsService(
      {
        user_notifications: {
          findFirst,
          findMany,
          count: jest.fn().mockResolvedValue(0),
        },
      } as unknown as PrismaService,
      {} as AuditLogService,
    );
    await service.list('caller', 'cursor');
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: 'cursor', user_id: 'caller' },
    });
    expect(findMany).toHaveBeenCalledWith({
      where: { user_id: 'caller' },
      cursor: { id: 'cursor' },
      skip: 1,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: 50,
    });
  });
  it('denies a foreign or deleted cursor before reading a page', async () => {
    const findMany = jest.fn();
    const service = new NotificationsService(
      {
        user_notifications: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany,
        },
      } as unknown as PrismaService,
      {} as AuditLogService,
    );
    await expect(service.list('caller', 'foreign')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(findMany).not.toHaveBeenCalled();
  });
});
