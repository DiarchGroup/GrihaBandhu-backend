import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AuditLogService } from '../src/infrastructure/audit/audit-log.service';
import { createWorkflowsFixture, fixtureIds } from './fixtures/workflows';
const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite('operator publication and public package catalog', () => {
  let fixture: Awaited<ReturnType<typeof createWorkflowsFixture>>;
  const http = () => fixture.app.getHttpServer();
  const base = '/api/v1/service-packages';
  const draft = () => ({
    requestKey: randomUUID(),
    title: 'Synthetic service scope',
    description: 'Provider-free package fixture',
    scopeText: 'Fixture consultation and drawing scope only',
    exclusionsText: 'No gateway or guarantee',
    termsText:
      'Fixture-only operator approved terms; no legal contract or charge.',
    priceInr: 125000,
  });
  async function create(
    payload: ReturnType<typeof draft> & { supersedesId?: string } = draft(),
  ) {
    const response = await request(http())
      .post(`${base}/drafts`)
      .set('x-fixture-actor', 'platform')
      .send(payload)
      .expect(201);
    return response.body as {
      id: string;
      groupId: string;
      revision: number;
      status: string;
    };
  }
  function publish(id: string, expectedRevision = 0) {
    return request(http())
      .post(`${base}/drafts/${id}/publish`)
      .set('x-fixture-actor', 'platform')
      .send({
        expectedRevision,
        approvedForPublication: true,
        approvalNote: 'Synthetic approved fixture terms reference',
      });
  }
  beforeAll(async () => {
    fixture = await createWorkflowsFixture(url!);
  });
  beforeEach(async () => {
    await fixture.reset();
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await fixture.reset();
    await fixture.close();
  });
  it('allows anonymous public reads but denies private catalog access and ownership injection', async () => {
    await request(http())
      .get(base)
      .expect(200)
      .expect({ items: [], nextCursor: null });
    await request(http()).get(`${base}/drafts`).expect(401);
    await request(http())
      .get(`${base}/drafts`)
      .set('x-fixture-actor', 'staff')
      .expect(403);
    await request(http())
      .post(`${base}/drafts`)
      .set('x-fixture-actor', 'staff')
      .send(draft())
      .expect(403);
    await request(http())
      .post(`${base}/drafts`)
      .set('x-fixture-actor', 'platform')
      .send({ ...draft(), status: 'PUBLISHED', publishedBy: fixtureIds.owner })
      .expect(400);
  });
  it('creates once on concurrent retries, keeps drafts private and requires reviewed publication', async () => {
    const payload = draft();
    const replies = await Promise.all(
      [0, 1].map(() =>
        request(http())
          .post(`${base}/drafts`)
          .set('x-fixture-actor', 'platform')
          .send(payload)
          .expect(201),
      ),
    );
    const first = replies[0].body as { id: string; revision: number };
    expect((replies[1].body as { id: string }).id).toBe(first.id);
    expect(await fixture.prisma.service_package_versions.count()).toBe(1);
    expect(
      await fixture.prisma.audit_logs.count({
        where: {
          resource_id: first.id,
          action: 'service_package.draft.create',
        },
      }),
    ).toBe(1);
    await request(http())
      .post(`${base}/drafts`)
      .set('x-fixture-actor', 'platform')
      .send({ ...payload, title: 'Changed reused key' })
      .expect(409);
    await request(http())
      .get(base)
      .expect(200)
      .expect({ items: [], nextCursor: null });
    await request(http()).get(`${base}?cursor=${first.id}`).expect(404);
    await request(http())
      .post(`${base}/drafts/${first.id}/publish`)
      .set('x-fixture-actor', 'platform')
      .send({
        expectedRevision: 0,
        approvedForPublication: false,
        approvalNote: 'Synthetic invalid confirmation',
      })
      .expect(400);
    await request(http())
      .patch(`${base}/drafts/${first.id}`)
      .set('x-fixture-actor', 'platform')
      .send({
        ...payload,
        requestKey: undefined,
        expectedRevision: 0,
        priceInr: null,
      })
      .expect(200);
    await request(http())
      .patch(`${base}/drafts/${first.id}`)
      .set('x-fixture-actor', 'platform')
      .send({ ...payload, requestKey: undefined, expectedRevision: 0 })
      .expect(409);
    await publish(first.id, 1).expect(201);
    const publicPage = await request(http()).get(base).expect(200);
    expect(publicPage.body).toMatchObject({
      items: [{ id: first.id, priceInr: null, currency: 'INR' }],
    });
    for (const field of [
      'approvalNote',
      'publishedBy',
      'createdBy',
      'request_key',
      'input_hash',
      'approved fixture terms reference',
    ])
      expect(JSON.stringify(publicPage.body)).not.toContain(field);
    await request(http())
      .patch(`${base}/drafts/${first.id}`)
      .set('x-fixture-actor', 'platform')
      .send({ ...payload, requestKey: undefined, expectedRevision: 2 })
      .expect(409);
  });
  it('serializes new versions and publication, retaining the previous public offer until replacement', async () => {
    const initial = await create();
    await publish(initial.id).expect(201);
    const versions = await Promise.all(
      [0, 1].map(() =>
        request(http())
          .post(`${base}/drafts`)
          .set('x-fixture-actor', 'platform')
          .send({
            ...draft(),
            supersedesId: initial.id,
            title: 'Revised fixture offer',
            priceInr: null,
          }),
      ),
    );
    expect(versions.map((value) => value.status).sort()).toEqual([201, 409]);
    const next = versions.find((value) => value.status === 201)!.body as {
      id: string;
    };
    const before = await request(http()).get(base).expect(200);
    expect(before.body).toMatchObject({ items: [{ id: initial.id }] });
    const published = await Promise.all([publish(next.id), publish(next.id)]);
    expect(published.map((value) => value.status).sort()).toEqual([201, 409]);
    const current = await request(http()).get(base).expect(200);
    expect(current.body).toMatchObject({
      items: [{ id: next.id, version: 2, priceInr: null }],
    });
    expect(
      await fixture.prisma.service_package_versions.count({
        where: { group_id: initial.groupId, status: 'PUBLISHED' },
      }),
    ).toBe(1);
    expect(
      (
        await fixture.prisma.service_package_versions.findUniqueOrThrow({
          where: { id: initial.id },
        })
      ).status,
    ).toBe('ARCHIVED');
    await request(http())
      .post(`${base}/drafts/${next.id}/archive`)
      .set('x-fixture-actor', 'platform')
      .send({ expectedRevision: 1, note: 'Synthetic withdrawal' })
      .expect(201);
    await request(http())
      .get(base)
      .expect(200)
      .expect({ items: [], nextCursor: null });
  });
  it('rolls back replacement publication and prior-version archival when audit fails', async () => {
    const initial = await create();
    await publish(initial.id).expect(201);
    const next = await create({
      ...draft(),
      supersedesId: initial.id,
    });
    const audit = fixture.app.get(AuditLogService);
    jest
      .spyOn(audit, 'record')
      .mockRejectedValueOnce(new Error('Synthetic audit outage'));
    await publish(next.id).expect(500);
    const rows = await fixture.prisma.service_package_versions.findMany({
      where: { group_id: initial.groupId },
      orderBy: { version: 'asc' },
    });
    expect(rows.map((row) => row.status)).toEqual(['PUBLISHED', 'DRAFT']);
    const visible = await request(http()).get(base).expect(200);
    expect(visible.body).toMatchObject({ items: [{ id: initial.id }] });
  });
  it('returns a complete bounded public catalog across pages without draft cursors', async () => {
    await fixture.prisma.service_package_versions.createMany({
      data: Array.from({ length: 23 }, (_, index) => {
        const id = randomUUID();
        return {
          id,
          group_id: id,
          version: 1,
          status: 'PUBLISHED',
          request_key: randomUUID(),
          input_hash: 'fixture',
          title: `Fixture package ${index}`,
          description: 'Synthetic fixture description',
          scope_text: 'Synthetic scope',
          exclusions_text: '',
          terms_text: 'Synthetic approved fixture terms',
          price_inr: null,
          created_by: fixtureIds.platform,
          published_by: fixtureIds.platform,
          published_at: new Date(),
          approval_note: 'Synthetic approval reference',
        };
      }),
    });
    const page1 = await request(http()).get(base).expect(200);
    const body1 = page1.body as { items: { id: string }[]; nextCursor: string };
    expect(body1.items).toHaveLength(20);
    expect(body1.nextCursor).toBeTruthy();
    const page2 = await request(http())
      .get(`${base}?cursor=${body1.nextCursor}`)
      .expect(200);
    const body2 = page2.body as { items: { id: string }[]; nextCursor: null };
    expect(body2.items).toHaveLength(3);
    expect(body2.nextCursor).toBeNull();
    expect(
      new Set([...body1.items, ...body2.items].map((row) => row.id)).size,
    ).toBe(23);
  });
});
