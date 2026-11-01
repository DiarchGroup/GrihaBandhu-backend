import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import request from 'supertest';
import { createWorkflowsFixture, fixtureIds } from './fixtures/workflows';
const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite('planner recovery with isolated PostgreSQL and provider fixtures', () => {
  let fixture: Awaited<ReturnType<typeof createWorkflowsFixture>>;
  const scope = {
    type: 'ORGANIZATION' as const,
    organizationId: fixtureIds.org,
  };
  const preferences = {
    bhk: '2',
    kitchen: 'closed L-shape',
    specials: [],
    features: [],
    vastu: 'flexible',
    floors: 1,
  };
  const base = `/api/v1/projects/${fixtureIds.project}/ai-planner`;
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
  const enqueue = (sessionId?: string) =>
    fixture.jobs.enqueue(
      fixtureIds.project,
      scope,
      {
        ...preferences,
        requestKey: randomUUID(),
        ...(sessionId ? { sessionId } : {}),
      },
      'GENERATE',
      fixtureIds.owner,
    );
  it('expires a stale owned lease without a worker or provider replay, and denies other callers', async () => {
    const job = await enqueue();
    await fixture.prisma.planner_jobs.update({
      where: { id: job.id },
      data: {
        status: 'RUNNING',
        lease_token: 'fixture-stale-token',
        lease_expires_at: new Date(0),
      },
    });
    await request(fixture.app.getHttpServer())
      .get(`${base}/jobs/${job.id}`)
      .expect(401);
    await request(fixture.app.getHttpServer())
      .get(`${base}/jobs/${job.id}`)
      .set('x-fixture-actor', 'staff')
      .expect(404);
    const response = await request(fixture.app.getHttpServer())
      .get(`${base}/jobs/${job.id}`)
      .set('x-fixture-actor', 'owner')
      .expect(200);
    expect((response.body as { status: string }).status).toBe('UNCERTAIN');
    expect(
      (
        await fixture.prisma.planner_jobs.findUniqueOrThrow({
          where: { id: job.id },
        })
      ).lease_token,
    ).toBe('fixture-stale-token');
    expect(fixture.control.planCalls).toBe(0);
    expect(fixture.control.drawingCalls).toBe(0);
  });
  it('retains old unfinished work alongside twenty newer terminal jobs', async () => {
    const job = await enqueue();
    await fixture.prisma.planner_jobs.update({
      where: { id: job.id },
      data: { status: 'UNCERTAIN', created_at: new Date(0) },
    });
    await fixture.prisma.planner_jobs.createMany({
      data: Array.from({ length: 25 }, () => ({
        id: randomUUID(),
        organization_id: fixtureIds.org,
        project_id: fixtureIds.project,
        user_id: fixtureIds.owner,
        request_key: randomUUID(),
        input_hash: 'fixture-only',
        kind: 'GENERATE',
        session_id: job.sessionId,
        payload_json: {},
        status: 'SUCCEEDED',
      })),
    });
    const response = await request(fixture.app.getHttpServer())
      .get(`${base}/jobs`)
      .set('x-fixture-actor', 'owner')
      .expect(200);
    const rows = response.body as { id: string; status: string }[];
    expect(rows).toHaveLength(21);
    expect(rows[0]).toMatchObject({ id: job.id, status: 'UNCERTAIN' });
    expect(rows.filter((row) => row.status === 'SUCCEEDED')).toHaveLength(20);
  });
  it('concurrent repeated owner closes preserve one audit event and a single cancellation', async () => {
    const job = await enqueue();
    const results = await Promise.all(
      [1, 2].map(() =>
        request(fixture.app.getHttpServer())
          .post(`${base}/jobs/${job.id}/close`)
          .set('x-fixture-actor', 'owner')
          .expect(201),
      ),
    );
    for (const result of results)
      expect((result.body as { status: string }).status).toBe('CANCELLED');
    expect(
      await fixture.prisma.audit_logs.count({
        where: { resource_id: job.id, action: 'planner_job.close' },
      }),
    ).toBe(1);
    expect(fixture.control.planCalls).toBe(0);
  });
  it('rejects legacy mutations of an unfinished durable session before provider execution', async () => {
    const job = await enqueue();
    await request(fixture.app.getHttpServer())
      .post(`${base}/generate`)
      .set('x-fixture-actor', 'owner')
      .send({ ...preferences, sessionId: job.sessionId })
      .expect(409);
    await request(fixture.app.getHttpServer())
      .post(`${base}/drawings`)
      .set('x-fixture-actor', 'owner')
      .send({
        sessionId: job.sessionId,
        floor: 'Ground floor',
        drawingType: 'floor-plan',
      })
      .expect(409);
    expect(fixture.control.planCalls).toBe(0);
    expect(fixture.control.drawingCalls).toBe(0);
  });
  it('rejects late legacy persistence after a durable job is accepted without overwriting the saved plan', async () => {
    const original = await fixture.planner.generate(
      fixtureIds.project,
      scope,
      preferences,
      fixtureIds.owner,
    );
    let release!: () => void;
    fixture.control.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const late = fixture.planner
      .generate(
        fixtureIds.project,
        scope,
        { ...preferences, bhk: '3', sessionId: original.sessionId },
        fixtureIds.owner,
      )
      .catch((error: unknown) => error);
    try {
      for (let i = 0; i < 200 && fixture.control.planCalls < 2; i++)
        await new Promise((resolve) => setTimeout(resolve, 10));
      expect(fixture.control.planCalls).toBe(2);
      await enqueue(original.sessionId);
    } finally {
      release();
    }
    expect(await late).toBeInstanceOf(ConflictException);
    const saved = await fixture.prisma.planner_sessions.findUniqueOrThrow({
      where: { id: original.sessionId },
    });
    expect(JSON.parse(saved.preferences_json) as { bhk: string }).toMatchObject(
      { bhk: '2' },
    );
    expect(saved.last_job_id).toBeNull();
    expect(
      await fixture.prisma.planner_jobs.count({
        where: { session_id: original.sessionId, status: 'QUEUED' },
      }),
    ).toBe(1);
  });
  it('serializes concurrent replacement of an initially empty floor without duplicate image rows', async () => {
    const original = await fixture.planner.generate(
      fixtureIds.project,
      scope,
      preferences,
      fixtureIds.owner,
    );
    await Promise.all(
      [1, 2].map(() =>
        fixture.planner.addDrawing(
          fixtureIds.project,
          scope,
          {
            sessionId: original.sessionId,
            floor: 'Ground floor',
            drawingType: 'floor-plan',
          },
          fixtureIds.owner,
        ),
      ),
    );
    const images = await fixture.prisma.planner_images.findMany({
      where: {
        session_id: original.sessionId,
        floor: 'Ground floor',
        drawing_type: 'floor-plan',
      },
    });
    expect(images).toHaveLength(1);
    const stream = await fixture.storage.openRead(images[0].storage_key);
    expect(stream).toBeDefined();
    expect(fixture.control.drawingCalls).toBe(2);
  });
  it('restores the latest 200 messages, retaining actual chronological order for large history', async () => {
    const original = await fixture.planner.generate(
      fixtureIds.project,
      scope,
      preferences,
      fixtureIds.owner,
    );
    await fixture.prisma.planner_messages.deleteMany({
      where: { session_id: original.sessionId },
    });
    await fixture.prisma.planner_messages.createMany({
      data: Array.from({ length: 240 }, (_, index) => ({
        id: randomUUID(),
        session_id: original.sessionId,
        sender: 'bot',
        message: `Fixture message ${index}`,
        created_at: new Date(index * 1000).toISOString(),
      })),
    });
    const detail = await fixture.planner.getSession(
      fixtureIds.project,
      original.sessionId,
      scope,
    );
    expect(detail.messages).toHaveLength(200);
    expect(detail.messageWindow).toEqual({ limit: 200, hasEarlier: true });
    expect(detail.messages[0].message).toBe('Fixture message 40');
    expect(detail.messages[199].message).toBe('Fixture message 239');
  });
});
