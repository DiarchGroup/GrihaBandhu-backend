import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createWorkflowsFixture, fixtureIds } from './fixtures/workflows';
const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite('scoped provider-free operational readiness', () => {
  let fixture: Awaited<ReturnType<typeof createWorkflowsFixture>>;
  beforeAll(async () => {
    fixture = await createWorkflowsFixture(url!);
  });
  afterAll(async () => {
    await fixture.close();
  });
  beforeEach(async () => {
    await fixture.reset();
  });
  it('denies anonymous and homeowner access before exposing operational aggregates', async () => {
    await request(fixture.app.getHttpServer())
      .get('/api/v1/operations/readiness')
      .expect(401);
    await request(fixture.app.getHttpServer())
      .get('/api/v1/operations/readiness')
      .set('x-fixture-actor', 'owner')
      .expect(403);
  });
  it('derives aggregate scope from identity, reports configuration honestly and invokes no provider', async () => {
    const preferences = {
      bhk: '2',
      kitchen: 'closed',
      specials: [],
      features: [],
      vastu: 'flexible',
      floors: 1,
    };
    await fixture.jobs.enqueue(
      fixtureIds.project,
      { type: 'ORGANIZATION', organizationId: fixtureIds.org },
      { ...preferences, requestKey: randomUUID() },
      'GENERATE',
      fixtureIds.owner,
    );
    await fixture.jobs.enqueue(
      fixtureIds.otherProject,
      { type: 'ORGANIZATION', organizationId: fixtureIds.otherOrg },
      { ...preferences, requestKey: randomUUID() },
      'GENERATE',
      fixtureIds.other,
    );
    const response = await request(fixture.app.getHttpServer())
      .get(`/api/v1/operations/readiness?organizationId=${fixtureIds.otherOrg}`)
      .set('x-fixture-actor', 'staff')
      .expect(200);
    expect(response.body).toMatchObject({
      scope: 'organization',
      planner: {
        queued: 1,
        running: 0,
        uncertain: 0,
        failed: 0,
        workerEnabled: false,
      },
      configuration: {
        ai: 'unconfigured',
        storage: 'local_instance',
        onlineCheckout: 'unconfigured',
        fullAccountDeletion: 'retention_required',
      },
    });
    expect(JSON.stringify(response.body)).not.toMatch(
      /apiKey|authToken|storage_key|wf-owner|wf-other|workflow-fixture.example/,
    );
    const platform = await request(fixture.app.getHttpServer())
      .get('/api/v1/operations/readiness')
      .set('x-fixture-actor', 'platform')
      .expect(200);
    expect(platform.body).toMatchObject({
      scope: 'platform',
      planner: { queued: 2 },
    });
    expect(fixture.control.planCalls).toBe(0);
  });
});
