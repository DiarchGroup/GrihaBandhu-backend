import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AuditLogService } from '../src/infrastructure/audit/audit-log.service';
import { createWorkflowsFixture, fixtureIds } from './fixtures/workflows';
const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite('account erasure request lifecycle with isolated real PostgreSQL', () => {
  let fixture: Awaited<ReturnType<typeof createWorkflowsFixture>>;
  const own = '/api/v1/account/erasure-requests';
  const admin = '/api/v1/privacy/erasure-requests';
  beforeAll(async () => {
    fixture = await createWorkflowsFixture(url!);
  });
  beforeEach(async () => {
    await fixture.reset();
  });
  afterAll(async () => {
    if (fixture) {
      await fixture.reset();
      await fixture.close();
    }
  });
  const http = () => fixture.app.getHttpServer();
  const submit = (
    requestKey = randomUUID(),
    reason = 'Please review account erasure and required retention.',
  ) =>
    request(http())
      .post(own)
      .set('x-fixture-actor', 'owner')
      .send({ requestKey, reason });
  it('rejects anonymous, ordinary-admin triage and foreign-account mutation', async () => {
    await request(http()).get(own).expect(401);
    await request(http())
      .get(admin)
      .set('x-fixture-actor', 'staff')
      .expect(403);
    const created = await submit().expect(201);
    const id = (created.body as { id: string }).id;
    await request(http())
      .post(`${own}/${id}/withdraw`)
      .set('x-fixture-actor', 'other')
      .send({ revision: 0 })
      .expect(404);
    const foreign = await request(http())
      .get(own)
      .set('x-fixture-actor', 'other')
      .expect(200);
    expect((foreign.body as { items: unknown[] }).items).toHaveLength(0);
    await request(http())
      .post(`${admin}/${id}/review`)
      .set('x-fixture-actor', 'owner')
      .send({
        status: 'REVIEWING',
        note: 'Not an authorized review',
        revision: 0,
      })
      .expect(403);
    await request(http())
      .post(own)
      .set('x-fixture-actor', 'owner')
      .send({
        requestKey: randomUUID(),
        reason: 'Another user request',
        userId: fixtureIds.other,
      })
      .expect(400);
  });
  it('makes repeated/lost submissions idempotent and permits only one active request', async () => {
    const key = randomUUID();
    const results = await Promise.all([
      submit(key).expect(201),
      submit(key).expect(201),
    ]);
    const id = (results[0].body as { id: string }).id;
    expect((results[1].body as { id: string }).id).toBe(id);
    expect(
      await fixture.prisma.account_erasure_requests.count({
        where: { user_id: fixtureIds.owner },
      }),
    ).toBe(1);
    expect(
      await fixture.prisma.audit_logs.count({
        where: { resource_id: id, action: 'account.erasure.request' },
      }),
    ).toBe(1);
    await submit(key, 'Different reason with the same retry key').expect(409);
    await submit().expect(409);
    const history = await request(http())
      .get(own)
      .set('x-fixture-actor', 'owner')
      .expect(200);
    expect(history.body as object).toMatchObject({ executionSupported: false });
    expect(
      String(
        (history.body as { retainedRecordsMessage: string })
          .retainedRecordsMessage,
      ),
    ).toContain('No account');
  });
  it('records only review/pending-policy states, rejects stale revisions and never executes erasure', async () => {
    const created = await submit().expect(201);
    const id = (created.body as { id: string }).id;
    const review = {
      revision: 0,
      status: 'REVIEWING',
      note: 'Review started; records retained pending policy.',
    };
    await request(http())
      .post(`${admin}/${id}/review`)
      .set('x-fixture-actor', 'platform')
      .send(review)
      .expect(201);
    await request(http())
      .post(`${admin}/${id}/review`)
      .set('x-fixture-actor', 'platform')
      .send(review)
      .expect(201);
    await request(http())
      .post(`${own}/${id}/withdraw`)
      .set('x-fixture-actor', 'owner')
      .send({ revision: 0 })
      .expect(409);
    await request(http())
      .post(`${admin}/${id}/review`)
      .set('x-fixture-actor', 'platform')
      .send({
        revision: 1,
        status: 'ERASED',
        note: 'This must never be accepted',
      })
      .expect(400);
    await request(http())
      .post(`${admin}/${id}/review`)
      .set('x-fixture-actor', 'platform')
      .send({
        revision: 1,
        status: 'AWAITING_POLICY',
        note: 'Retention decision and separate execution are required.',
      })
      .expect(201);
    const queue = await request(http())
      .get(admin)
      .set('x-fixture-actor', 'platform')
      .expect(200);
    const item = (queue.body as { items: { account: object }[] }).items[0];
    expect(Object.keys(item.account).sort()).toEqual(['email', 'name']);
    expect(
      await fixture.prisma.users.findUnique({
        where: { id: fixtureIds.owner },
      }),
    ).not.toBeNull();
    await request(http())
      .post(`${own}/${id}/withdraw`)
      .set('x-fixture-actor', 'owner')
      .send({ revision: 2 })
      .expect(201);
    await request(http())
      .post(`${own}/${id}/withdraw`)
      .set('x-fixture-actor', 'owner')
      .send({ revision: 2 })
      .expect(201);
    expect(
      (
        await fixture.prisma.account_erasure_requests.findUniqueOrThrow({
          where: { id },
        })
      ).status,
    ).toBe('WITHDRAWN');
  });
  it('serializes competing withdrawal/review and commits exactly one revision', async () => {
    const created = await submit().expect(201);
    const id = (created.body as { id: string }).id;
    const responses = await Promise.all([
      request(http())
        .post(`${own}/${id}/withdraw`)
        .set('x-fixture-actor', 'owner')
        .send({ revision: 0 }),
      request(http())
        .post(`${admin}/${id}/review`)
        .set('x-fixture-actor', 'platform')
        .send({
          revision: 0,
          status: 'REVIEWING',
          note: 'Concurrent review of a retained request',
        }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      201, 409,
    ]);
    const row = await fixture.prisma.account_erasure_requests.findUniqueOrThrow(
      { where: { id } },
    );
    expect(row.revision).toBe(1);
    expect(
      await fixture.prisma.audit_logs.count({ where: { resource_id: id } }),
    ).toBe(2);
  });
  it('rolls state changes back when audit persistence fails', async () => {
    const audit = fixture.app.get(AuditLogService);
    const failed = jest
      .spyOn(audit, 'record')
      .mockRejectedValueOnce(new Error('fixture audit unavailable'));
    await submit().expect(500);
    expect(
      await fixture.prisma.account_erasure_requests.count({
        where: { user_id: fixtureIds.owner },
      }),
    ).toBe(0);
    failed.mockRestore();
    const created = await submit().expect(201);
    const id = (created.body as { id: string }).id;
    const failedReview = jest
      .spyOn(audit, 'record')
      .mockRejectedValueOnce(new Error('fixture audit unavailable'));
    await request(http())
      .post(`${admin}/${id}/review`)
      .set('x-fixture-actor', 'platform')
      .send({
        revision: 0,
        status: 'REVIEWING',
        note: 'This review must roll back atomically',
      })
      .expect(500);
    expect(
      await fixture.prisma.account_erasure_requests.findUniqueOrThrow({
        where: { id },
      }),
    ).toMatchObject({ revision: 0, status: 'REQUESTED' });
    failedReview.mockRestore();
  });
  it('pages tied-timestamp own history completely and rejects foreign cursors', async () => {
    const stamp = new Date('2026-10-01T12:00:00Z');
    await fixture.prisma.account_erasure_requests.createMany({
      data: Array.from({ length: 51 }, () => ({
        id: randomUUID(),
        user_id: fixtureIds.owner,
        request_key: randomUUID(),
        input_hash: 'fixture-only',
        status: 'WITHDRAWN',
        reason: 'Synthetic withdrawn request history',
        created_at: stamp,
      })),
    });
    const foreign = await fixture.prisma.account_erasure_requests.create({
      data: {
        id: randomUUID(),
        user_id: fixtureIds.other,
        request_key: randomUUID(),
        input_hash: 'fixture-only',
        reason: 'Other account private request',
      },
    });
    await request(http())
      .get(`${own}?before=${foreign.id}`)
      .set('x-fixture-actor', 'owner')
      .expect(404);
    const first = await request(http())
      .get(own)
      .set('x-fixture-actor', 'owner')
      .expect(200);
    const page = first.body as { items: { id: string }[]; nextBefore: string };
    expect(page.items).toHaveLength(50);
    const second = await request(http())
      .get(`${own}?before=${page.nextBefore}`)
      .set('x-fixture-actor', 'owner')
      .expect(200);
    const last = (second.body as { items: { id: string }[] }).items;
    expect(last).toHaveLength(1);
    expect(new Set([...page.items, ...last].map((row) => row.id)).size).toBe(
      51,
    );
  });
});
