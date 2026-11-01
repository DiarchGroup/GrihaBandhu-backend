import { randomUUID } from 'node:crypto';
import { get } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { createWorkflowsFixture, fixtureIds } from './fixtures/workflows';
import { ACCOUNT_EXPORT_PAGE_SIZE } from '../src/modules/account/account.service';

const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite('independent real HTTP privacy export acceptance', () => {
  let fixture: Awaited<ReturnType<typeof createWorkflowsFixture>>;
  beforeAll(async () => {
    fixture = await createWorkflowsFixture(url!);
    await fixture.app.listen(0, '127.0.0.1');
  });
  beforeEach(async () => {
    await fixture.reset();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });
  afterAll(async () => {
    await fixture.reset();
    await fixture.close();
  });
  const endpoint = '/api/v1/account/export';
  async function seedHistory(count: number) {
    const stamp = new Date(Date.now() - 60_000);
    const ids = Array.from({ length: count }, () => randomUUID()).sort();
    await fixture.prisma.user_notifications.createMany({
      data: ids.map((id) => ({
        id,
        user_id: fixtureIds.staff,
        event_key: `independent-export:${id}`,
        category: 'fixture',
        title: 'Synthetic own notification',
        body: 'Synthetic fixture data only.',
        resource_path: `/account-documents?project=${fixtureIds.project}`,
        created_at: stamp,
      })),
    });
    await fixture.prisma.user_notifications.create({
      data: {
        id: randomUUID(),
        user_id: fixtureIds.other,
        event_key: 'independent-other',
        category: 'fixture',
        title: 'OTHER ACCOUNT PRIVATE FIXTURE',
        body: 'Never export another account.',
        resource_path: `/account-documents?project=${fixtureIds.otherProject}`,
        created_at: stamp,
      },
    });
    return ids;
  }
  it('exports every row across tied-timestamp pages and excludes other accounts and authentication data', async () => {
    const ids = await seedHistory(ACCOUNT_EXPORT_PAGE_SIZE * 3 + 1);
    await request(fixture.app.getHttpServer()).get(endpoint).expect(401);
    const read = jest.spyOn(fixture.prisma.user_notifications, 'findMany');
    const result = await request(fixture.app.getHttpServer())
      .get(endpoint)
      .set('x-fixture-actor', 'staff')
      .expect(200);
    const body = result.body as {
      notifications: { id: string }[];
      profile: { id: string };
      complete: boolean;
    };
    expect(body.complete).toBe(true);
    expect(body.profile.id).toBe(fixtureIds.staff);
    expect(body.notifications.map((row) => row.id)).toEqual(ids);
    expect(read).toHaveBeenCalledTimes(4);
    for (const [options] of read.mock.calls)
      expect(options).toMatchObject({
        take: ACCOUNT_EXPORT_PAGE_SIZE,
        where: { user_id: fixtureIds.staff },
      });
    expect(result.headers['cache-control']).toContain('no-store');
    expect(result.headers['content-disposition']).toContain('attachment');
    expect(result.text).not.toContain('OTHER ACCOUNT PRIVATE FIXTURE');
    for (const secret of [
      'wos_session',
      'storage_key',
      'ip_address',
      'user_agent',
      'sealed_session',
    ])
      expect(result.text).not.toContain(secret);
  });
  it('fails the download when a later database page cannot be read', async () => {
    await seedHistory(ACCOUNT_EXPORT_PAGE_SIZE + 1);
    const original = fixture.prisma.user_notifications.findMany.bind(
      fixture.prisma.user_notifications,
    ) as typeof fixture.prisma.user_notifications.findMany;
    jest
      .spyOn(fixture.prisma.user_notifications, 'findMany')
      .mockImplementationOnce((options) => original(options))
      .mockRejectedValueOnce(new Error('fixture second page unavailable'));
    await expect(
      request(fixture.app.getHttpServer())
        .get(endpoint)
        .set('x-fixture-actor', 'staff')
        .buffer(true),
    ).rejects.toBeDefined();
  });
  it('stops querying later pages and collections after the HTTP consumer disconnects', async () => {
    await seedHistory(ACCOUNT_EXPORT_PAGE_SIZE + 1);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = fixture.prisma.user_notifications.findMany.bind(
      fixture.prisma.user_notifications,
    ) as typeof fixture.prisma.user_notifications.findMany;
    const read = jest
      .spyOn(fixture.prisma.user_notifications, 'findMany')
      .mockImplementationOnce(
        (options) =>
          original(options).then(async (rows) => {
            await gate;
            return rows;
          }) as ReturnType<typeof original>,
      );
    const sessions = jest.spyOn(fixture.prisma.user_sessions, 'findMany');
    const activity = jest.spyOn(
      fixture.prisma.user_activity_events,
      'findMany',
    );
    const server = fixture.app.getHttpServer();
    const address = server.address() as AddressInfo;
    const closed = new Promise<void>((resolve) => {
      server.once('request', (_request, response) => {
        response.once('close', resolve);
      });
    });
    await new Promise<void>((resolve, reject) => {
      const req = get(
        {
          hostname: '127.0.0.1',
          port: address.port,
          path: endpoint,
          headers: { 'x-fixture-actor': 'staff' },
        },
        (response) => {
          response.once('data', () => {
            response.destroy();
            req.destroy();
            resolve();
          });
          response.on('error', () => undefined);
        },
      );
      req.on('error', reject);
    });
    await closed;
    release();
    await new Promise<void>((resolve) => setImmediate(resolve));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(read.mock.calls.length).toBeLessThanOrEqual(1);
    expect(sessions).not.toHaveBeenCalled();
    expect(activity).not.toHaveBeenCalled();
  });
});
