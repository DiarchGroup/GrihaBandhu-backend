import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createWorkflowsFixture, fixtureIds } from './fixtures/workflows';
const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite('document history with isolated Nest/PostgreSQL/storage', () => {
  let fixture: Awaited<ReturnType<typeof createWorkflowsFixture>>;
  const path = `/api/v1/projects/${fixtureIds.project}/documents`;
  const pdf = Buffer.from('%PDF-1.4\nDocument history fixture\n%%EOF');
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
  const upload = (supersedesId?: string) => {
    const req = request(http())
      .post(path)
      .set('x-fixture-actor', 'staff')
      .field('title', 'Agreement')
      .field('requestKey', randomUUID());
    if (supersedesId) req.field('supersedesId', supersedesId);
    return req.attach('file', pdf, {
      filename: 'agreement.pdf',
      contentType: 'application/pdf',
    });
  };
  type Document = {
    id: string;
    groupId: string;
    version: number;
    status: string;
    isLatest: boolean;
  };
  type Page = { items: Document[]; total: number; nextBefore: string | null };
  it('uses stable timestamp/id pagination and server latest flags across filters', async () => {
    const first = (await upload().expect(201)).body as Document;
    const second = (await upload(first.id).expect(201)).body as Document;
    const third = (await upload(second.id).expect(201)).body as Document;
    await fixture.prisma.project_documents.updateMany({
      where: { project_id: fixtureIds.project },
      data: { created_at: new Date('2026-10-31T00:00:00Z') },
    });
    const list = await request(http())
      .get(path)
      .query({ limit: 1 })
      .set('x-fixture-actor', 'owner')
      .expect(200);
    let page = list.body as Page;
    const ids = page.items.map((item) => item.id);
    expect(page.total).toBe(3);
    while (page.nextBefore) {
      const response = await request(http())
        .get(path)
        .query({ limit: 1, before: page.nextBefore })
        .set('x-fixture-actor', 'owner')
        .expect(200);
      page = response.body as Page;
      ids.push(...page.items.map((item) => item.id));
    }
    expect(new Set(ids).size).toBe(3);
    expect(ids).toEqual([...ids].sort().reverse());
    const history = (
      await request(http())
        .get(path)
        .query({ limit: 2, groupId: first.groupId, search: 'AGREE' })
        .set('x-fixture-actor', 'owner')
        .expect(200)
    ).body as Page;
    const all = (
      await request(http())
        .get(path)
        .set('x-fixture-actor', 'owner')
        .expect(200)
    ).body as Document[];
    expect(history.total).toBe(3);
    expect(all.filter((item) => item.isLatest).map((item) => item.id)).toEqual([
      third.id,
    ]);
    await request(http())
      .get(path)
      .query({ limit: 101 })
      .set('x-fixture-actor', 'owner')
      .expect(400);
    await request(http())
      .get(path)
      .query({ limit: 1, before: 'invalid' })
      .set('x-fixture-actor', 'owner')
      .expect(400);
    await request(http())
      .get(path)
      .query({ limit: 1, before: first.id, status: 'Approved' })
      .set('x-fixture-actor', 'owner')
      .expect(404);
    await request(http())
      .get(`/api/v1/projects/${fixtureIds.otherProject}/documents`)
      .query({ limit: 1, before: first.id })
      .set('x-fixture-actor', 'other')
      .expect(404);
  });
  it('does not skip database timestamps that differ only below JavaScript millisecond precision', async () => {
    const precision = async () =>
      fixture.prisma.$queryRaw<{ datetime_precision: number }[]>`
        SELECT datetime_precision FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'project_documents' AND column_name = 'created_at'`;
    expect((await precision())[0].datetime_precision).toBe(3);
    const ids: string[] = [];
    for (let index = 0; index < 3; index++)
      ids.push(((await upload().expect(201)).body as Document).id);
    // The migration deliberately uses TIMESTAMP(3). Exercise the higher-precision
    // cursor regression only in this disposable fixture, then restore its schema.
    await fixture.prisma
      .$executeRaw`ALTER TABLE project_documents ALTER COLUMN created_at TYPE TIMESTAMP(6)`;
    try {
      for (const [index, id] of ids.entries())
        await fixture.prisma
          .$executeRaw`UPDATE project_documents SET created_at = TIMESTAMP '2026-10-31 00:00:00.000001' + (${index} * INTERVAL '1 microsecond') WHERE id = ${id}`;
      const stored = await fixture.prisma.$queryRaw<{ fraction: string }[]>`
        SELECT to_char(created_at, 'US') AS fraction FROM project_documents
        WHERE project_id = ${fixtureIds.project} ORDER BY created_at`;
      expect(stored.map((row) => row.fraction)).toEqual([
        '000001',
        '000002',
        '000003',
      ]);
      let before: string | null = null;
      const seen: string[] = [];
      do {
        const response = await request(http())
          .get(path)
          .query({ limit: 1, ...(before ? { before } : {}) })
          .set('x-fixture-actor', 'owner')
          .expect(200);
        const page = response.body as Page;
        seen.push(...page.items.map((row) => row.id));
        before = page.nextBefore;
      } while (before);
      expect(seen).toEqual([...ids].reverse());
    } finally {
      await fixture.prisma
        .$executeRaw`ALTER TABLE project_documents ALTER COLUMN created_at TYPE TIMESTAMP(3)`;
    }
    expect((await precision())[0].datetime_precision).toBe(3);
  });
  it('rejects new reviews on obsolete pending versions and retains terminal review retries', async () => {
    const first = (await upload().expect(201)).body as Document;
    const second = (await upload(first.id).expect(201)).body as Document;
    await request(http())
      .patch(`${path}/${first.id}/review`)
      .set('x-fixture-actor', 'reviewer')
      .send({ status: 'Approved', note: 'Obsolete review' })
      .expect(409);
    const review = { status: 'Approved', note: 'Current version reviewed' };
    await request(http())
      .patch(`${path}/${second.id}/review`)
      .set('x-fixture-actor', 'reviewer')
      .send(review)
      .expect(200);
    await upload(second.id).expect(201);
    await request(http())
      .patch(`${path}/${second.id}/review`)
      .set('x-fixture-actor', 'reviewer')
      .send(review)
      .expect(200);
    expect(
      await fixture.prisma.audit_logs.count({
        where: { resource_id: second.id, action: 'document.review' },
      }),
    ).toBe(1);
  });
  it('serializes concurrent new version and review without approving the newer version implicitly', async () => {
    const first = (await upload().expect(201)).body as Document;
    const [replacement, review] = await Promise.all([
      upload(first.id),
      request(http())
        .patch(`${path}/${first.id}/review`)
        .set('x-fixture-actor', 'reviewer')
        .send({ status: 'Approved', note: 'Concurrent review' }),
    ]);
    expect(replacement.status).toBe(201);
    expect([200, 409]).toContain(review.status);
    const latest = await fixture.prisma.project_documents.findFirstOrThrow({
      where: { group_id: first.groupId },
      orderBy: { version: 'desc' },
    });
    expect(latest.version).toBe(2);
    expect(latest.status).toBe('Pending');
  });
  it('keeps metadata and returns unavailable when stored bytes cannot be opened', async () => {
    const first = (await upload().expect(201)).body as Document;
    const row = await fixture.prisma.project_documents.findUniqueOrThrow({
      where: { id: first.id },
    });
    await fixture.storage.remove(row.storage_key);
    await request(http())
      .get(`${path}/${first.id}/file`)
      .set('x-fixture-actor', 'owner')
      .expect(503);
    expect(
      await fixture.prisma.project_documents.count({ where: { id: first.id } }),
    ).toBe(1);
  });
});
