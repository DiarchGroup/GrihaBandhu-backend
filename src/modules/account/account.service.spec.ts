import { once } from 'node:events';
import { StreamableFile } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ACCOUNT_EXPORT_PAGE_SIZE, AccountService } from './account.service';

type HistoryRow = {
  id: string;
  user_id: string;
  created_at: Date;
  [key: string]: unknown;
};
type PageQuery = {
  where: {
    user_id: string;
    created_at: { lte: Date };
    id?: { gt: string };
  };
  take: number;
  select: Record<string, boolean>;
};
function fixture(count = 0) {
  const stamp = new Date('2026-10-01T12:00:00Z');
  const owned = Array.from({ length: count }, (_, index): HistoryRow => ({
    id: `row-${String(index).padStart(6, '0')}`,
    user_id: 'owner',
    created_at: stamp,
    title: `Notification ${index}`,
    metadata: { private: 'excluded' },
    user_agent: 'excluded',
  }));
  const rows = [
    ...owned,
    { id: 'foreign', user_id: 'other', created_at: stamp },
    { id: 'future', user_id: 'owner', created_at: new Date('2099-01-01') },
  ];
  const load = (args: PageQuery) => {
    const after = args.where.id?.gt;
    return Promise.resolve(
      rows
        .filter(
          (row) =>
            row.user_id === args.where.user_id &&
            row.created_at <= args.where.created_at.lte &&
            (!after || row.id > after),
        )
        .sort((a, b) => a.id.localeCompare(b.id))
        .slice(0, args.take)
        .map((row) =>
          Object.fromEntries(
            Object.entries(row).filter(([key]) => args.select[key]),
          ),
        ),
    );
  };
  const notifications = jest.fn(load);
  const sessions = jest.fn(load);
  const activity = jest.fn(load);
  const erasures = jest.fn(load);
  const profile = jest
    .fn()
    .mockResolvedValue({ id: 'owner', email: 'owner@fixture.example' });
  const prisma = {
    users: { findUnique: profile },
    user_notifications: { findMany: notifications },
    user_sessions: { findMany: sessions },
    user_activity_events: { findMany: activity },
    account_erasure_requests: { findMany: erasures },
  };
  const service = new AccountService(
    prisma as unknown as PrismaService,
    {} as AuditLogService,
  );
  return {
    service,
    owned,
    notifications,
    sessions,
    activity,
    erasures,
    profile,
  };
}
async function read(file: StreamableFile): Promise<string> {
  let raw = '';
  for await (const chunk of file.getStream()) raw += String(chunk);
  return raw;
}
describe('bounded complete account export', () => {
  it('exports all tied-timestamp history through bounded caller-only pages with a completion marker', async () => {
    const f = fixture(ACCOUNT_EXPORT_PAGE_SIZE * 3 + 17);
    const data = JSON.parse(
      await read(await f.service.exportData('owner')),
    ) as {
      complete: boolean;
      notifications: { id: string }[];
      sessions: { id: string }[];
      activity: { id: string }[];
      erasureRequests: { id: string }[];
      consistency: string;
    };
    expect(data.complete).toBe(true);
    for (const collection of [
      data.notifications,
      data.sessions,
      data.activity,
      data.erasureRequests,
    ])
      expect(collection.map((row) => row.id)).toEqual(
        f.owned.map((row) => row.id),
      );
    expect(data.consistency).toContain('not a transaction snapshot');
    for (const query of [f.notifications, f.sessions, f.activity, f.erasures]) {
      expect(query).toHaveBeenCalledTimes(4);
      for (const [args] of query.mock.calls) {
        expect(args.take).toBe(ACCOUNT_EXPORT_PAGE_SIZE);
        expect(args.where.user_id).toBe('owner');
        expect(args.select).not.toHaveProperty('metadata');
        expect(args.select).not.toHaveProperty('user_agent');
        expect(args.select).not.toHaveProperty('ip_address');
      }
    }
  });
  it('validates the caller before streaming and never queries another account', async () => {
    const f = fixture();
    f.profile.mockResolvedValueOnce(null);
    await expect(f.service.exportData('missing')).rejects.toThrow(
      'Account not found',
    );
    expect(f.notifications).not.toHaveBeenCalled();
  });
  it('fails an interrupted query without completing or leaking database error text', async () => {
    const f = fixture(ACCOUNT_EXPORT_PAGE_SIZE * 2);
    f.notifications
      .mockImplementationOnce((args) =>
        Promise.resolve(f.owned.slice(0, args.take)),
      )
      .mockRejectedValueOnce(new Error('private SQL or token'));
    const file = await f.service.exportData('owner');
    let raw = '';
    await expect(
      (async () => {
        for await (const chunk of file.getStream()) raw += String(chunk);
      })(),
    ).rejects.toThrow('Account export could not complete');
    expect(raw).not.toContain('"complete":true');
    expect(raw).not.toContain('private SQL');
    expect(f.sessions).not.toHaveBeenCalled();
  });
  it('does not prefetch an entire history and stops fetching after consumer cancellation', async () => {
    const f = fixture(ACCOUNT_EXPORT_PAGE_SIZE * 30);
    const stream = (await f.service.exportData('owner')).getStream();
    expect(f.notifications).not.toHaveBeenCalled();
    const closed = once(stream, 'close');
    stream.once('data', () => stream.destroy());
    await closed;
    expect(f.notifications.mock.calls.length).toBeLessThanOrEqual(1);
    expect(f.sessions).not.toHaveBeenCalled();
    expect(f.activity).not.toHaveBeenCalled();
  });
  it('destroys the response on a stream failure instead of reporting a complete truncated download', async () => {
    const file = await fixture().service.exportData('owner');
    const destroy = jest.fn();
    const end = jest.fn();
    file.errorHandler(new Error('hidden error'), {
      destroyed: false,
      headersSent: true,
      statusCode: 200,
      send: jest.fn(),
      end,
      destroy,
    } as unknown as Parameters<typeof file.errorHandler>[1]);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(end).not.toHaveBeenCalled();
  });
});
