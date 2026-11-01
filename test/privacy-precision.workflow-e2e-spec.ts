import request from 'supertest';
import { createWorkflowsFixture, fixtureIds } from './fixtures/workflows';
const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite('complete private pagination with stored microsecond timestamps', () => {
  let fixture: Awaited<ReturnType<typeof createWorkflowsFixture>>;
  const count = 451;
  beforeAll(async () => {
    fixture = await createWorkflowsFixture(url!);
    const stored = await fixture.prisma.$queryRaw<
      { datetime_precision: number }[]
    >`SELECT datetime_precision FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'user_notifications' AND column_name = 'created_at'`;
    expect(stored[0].datetime_precision).toBe(3);
    // This disposable fixture explicitly models sub-millisecond history. The
    // production migration stays TIMESTAMP(3) and is restored after this suite.
    await fixture.prisma
      .$executeRaw`ALTER TABLE user_notifications ALTER COLUMN created_at TYPE TIMESTAMP(6)`;
  });
  beforeEach(async () => {
    await fixture.reset();
    // Every date below truncates to one JS millisecond; verify the database
    // actually retained the distinct microseconds required by this regression.
    await fixture.prisma.$executeRaw`
      INSERT INTO user_notifications (id, user_id, event_key, category, title, body, resource_path, created_at)
      SELECT '00000000-0000-4000-8000-' || lpad(i::text, 12, '0'), ${fixtureIds.owner},
             'privacy-precision:' || i::text, 'fixture', 'Precision fixture', 'Synthetic history',
             '/account-documents?project=wf-project-a',
             TIMESTAMP '2026-10-01 12:00:00' + (i * interval '1 microsecond')
      FROM generate_series(1, ${count}::int) AS i`;
    const stored = await fixture.prisma.$queryRaw<
      {
        distinct_dates: number;
        first_fraction: string;
        last_fraction: string;
      }[]
    >`SELECT count(DISTINCT created_at)::int AS distinct_dates,
        to_char(min(created_at), 'US') AS first_fraction,
        to_char(max(created_at), 'US') AS last_fraction
      FROM user_notifications WHERE user_id = ${fixtureIds.owner}`;
    expect(stored).toEqual([
      {
        distinct_dates: count,
        first_fraction: '000001',
        last_fraction: '000451',
      },
    ]);
  });
  afterAll(async () => {
    if (fixture) {
      try {
        await fixture.reset();
        await fixture.prisma
          .$executeRaw`ALTER TABLE user_notifications ALTER COLUMN created_at TYPE TIMESTAMP(3)`;
      } finally {
        await fixture.close();
      }
    }
  });
  const http = () => fixture.app.getHttpServer();
  it('exports every record once across more than two 200-row pages', async () => {
    const response = await request(http())
      .get('/api/v1/account/export')
      .set('x-fixture-actor', 'owner')
      .timeout({ response: 3000, deadline: 10000 })
      .expect(200);
    const data = JSON.parse(response.text) as {
      complete: boolean;
      notifications: { id: string }[];
    };
    expect(data.complete).toBe(true);
    expect(data.notifications).toHaveLength(count);
    expect(new Set(data.notifications.map((row) => row.id)).size).toBe(count);
    const expected = Array.from(
      { length: count },
      (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    );
    expect(data.notifications.map((row) => row.id)).toEqual(expected);
    const foreign = await request(http())
      .get('/api/v1/account/export')
      .set('x-fixture-actor', 'other')
      .expect(200);
    expect(
      (JSON.parse(foreign.text) as { notifications: unknown[] }).notifications,
    ).toHaveLength(0);
  });
  it('pages all inbox records chronologically using the database-native anchor', async () => {
    const ids: string[] = [];
    let before: string | null = null;
    for (let page = 0; page < 11; page++) {
      const response = await request(http())
        .get(`/api/v1/notifications${before ? `?before=${before}` : ''}`)
        .set('x-fixture-actor', 'owner')
        .expect(200);
      const data = response.body as {
        items: { id: string }[];
        nextBefore: string | null;
      };
      ids.push(...data.items.map((row) => row.id));
      before = data.nextBefore;
      if (!before) break;
    }
    expect(ids).toHaveLength(count);
    expect(new Set(ids).size).toBe(count);
    const expected = Array.from(
      { length: count },
      (_, i) =>
        `00000000-0000-4000-8000-${String(count - i).padStart(12, '0')}`,
    );
    expect(ids).toEqual(expected);
    await request(http())
      .get(`/api/v1/notifications?before=${ids[0]}`)
      .set('x-fixture-actor', 'other')
      .expect(404);
  });
});
