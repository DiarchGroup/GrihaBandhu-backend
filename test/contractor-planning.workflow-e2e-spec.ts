import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AuditLogService } from '../src/infrastructure/audit/audit-log.service';
import { createWorkflowsFixture, fixtureIds } from './fixtures/workflows';
const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite(
  'contractor internal roster and planning with isolated HTTP/PostgreSQL',
  () => {
    let fixture: Awaited<ReturnType<typeof createWorkflowsFixture>>;
    const projectPath = `/api/v1/projects/${fixtureIds.project}`;
    const rosterPath = '/api/v1/contractors';
    const details = (requestKey = randomUUID()) => ({
      requestKey,
      name: 'Fixture mason',
      trade: 'Masonry',
      city: 'Fixture city',
      contactDetails: 'private-contact@fixture.example',
      notes: 'Private operator note',
      availability: 'UNKNOWN',
    });
    type Row = {
      id: string;
      revision: number;
      status: string;
      internalReview: string;
    };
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
    async function reviewed() {
      const created = (
        await request(http())
          .post(rosterPath)
          .set('x-fixture-actor', 'staff')
          .send(details())
          .expect(201)
      ).body as Row;
      const response = await request(http())
        .patch(`${rosterPath}/${created.id}`)
        .set('x-fixture-actor', 'staff')
        .send({
          expectedRevision: created.revision,
          internalReview: 'REVIEWED',
          reviewNote: 'Internal operator checked this fixture record only',
        })
        .expect(200);
      return response.body as Row;
    }
    function failAudit(action: string) {
      const audit = fixture.app.get<AuditLogService>(AuditLogService);
      const record: AuditLogService['record'] = (input, client) =>
        AuditLogService.prototype.record.call(
          audit,
          input,
          client,
        ) as Promise<void>;
      return jest
        .spyOn(audit, 'record')
        .mockImplementation((input, client) =>
          input.action === action
            ? Promise.reject(new Error('Synthetic audit failure'))
            : record(input, client),
        );
    }
    it('rejects anonymous, homeowner roster management and untrusted tenant/verification fields', async () => {
      await request(http()).get(rosterPath).expect(401);
      await request(http())
        .get(rosterPath)
        .set('x-fixture-actor', 'owner')
        .expect(403);
      await request(http())
        .get(`${projectPath}/contractor-options`)
        .set('x-fixture-actor', 'owner')
        .expect(403);
      await request(http())
        .post(rosterPath)
        .set('x-fixture-actor', 'staff')
        .send({ ...details(), organizationId: fixtureIds.otherOrg })
        .expect(400);
      await request(http())
        .post(rosterPath)
        .set('x-fixture-actor', 'staff')
        .send({ ...details(), credentialVerified: true })
        .expect(400);
    });
    it('creates idempotently with atomic audit and requires a deliberate internal review before planning', async () => {
      const data = details();
      const created = await Promise.all(
        [1, 2].map(() =>
          request(http())
            .post(rosterPath)
            .set('x-fixture-actor', 'staff')
            .send(data)
            .expect(201),
        ),
      );
      const row = created[0].body as Row;
      expect((created[1].body as Row).id).toBe(row.id);
      expect(row.internalReview).toBe('NOT_REVIEWED');
      expect(
        await fixture.prisma.audit_logs.count({
          where: { resource_id: row.id, action: 'contractor.roster.create' },
        }),
      ).toBe(1);
      await request(http())
        .post(rosterPath)
        .set('x-fixture-actor', 'staff')
        .send({ ...data, trade: 'Changed' })
        .expect(409);
      await request(http())
        .post(`${projectPath}/contractor-plans`)
        .set('x-fixture-actor', 'staff')
        .send({ requestKey: randomUUID(), contractorId: row.id })
        .expect(409);
      await request(http())
        .patch(`${rosterPath}/${row.id}`)
        .set('x-fixture-actor', 'staff')
        .send({ expectedRevision: 1, internalReview: 'REVIEWED' })
        .expect(400);
      await request(http())
        .patch(`${rosterPath}/${row.id}`)
        .set('x-fixture-actor', 'staff')
        .send({
          expectedRevision: 1,
          internalReview: 'REVIEWED',
          reviewNote: 'Operator reviewed the record, not credentials',
        })
        .expect(200);
      await request(http())
        .patch(`${rosterPath}/${row.id}`)
        .set('x-fixture-actor', 'staff')
        .send({ expectedRevision: 1, availability: 'AVAILABLE' })
        .expect(409);
    });
    it('keeps roster contacts/operator notes and team planning/cancellation notes out of homeowner responses', async () => {
      const row = await reviewed();
      const payload = {
        requestKey: randomUUID(),
        contractorId: row.id,
        notes: 'Private project-team planning note',
      };
      const plans = await Promise.all(
        [1, 2].map(() =>
          request(http())
            .post(`${projectPath}/contractor-plans`)
            .set('x-fixture-actor', 'staff')
            .send(payload)
            .expect(201),
        ),
      );
      const plan = plans[0].body as {
        id: string;
        revision: number;
        status: string;
      };
      expect((plans[1].body as { id: string }).id).toBe(plan.id);
      expect(plan.status).toBe('PLANNED');
      await request(http())
        .post(`${projectPath}/contractor-plans`)
        .set('x-fixture-actor', 'staff')
        .send({ ...payload, requestKey: randomUUID() })
        .expect(409);
      const owner = await request(http())
        .get(`${projectPath}/contractor-plans`)
        .set('x-fixture-actor', 'owner')
        .expect(200);
      const raw = JSON.stringify(owner.body);
      for (const secret of [
        'private-contact@fixture.example',
        'Private operator note',
        'Internal operator checked',
        'Private project-team planning note',
        'contactDetails',
        'managementNotes',
        'reviewNote',
      ])
        expect(raw).not.toContain(secret);
      expect(raw).toContain('Fixture mason');
      expect(raw).toContain('PLANNED');
      const cancel = {
        expectedRevision: plan.revision,
        note: 'Private cancellation reason',
      };
      await Promise.all(
        [1, 2].map(() =>
          request(http())
            .patch(`${projectPath}/contractor-plans/${plan.id}/cancel`)
            .set('x-fixture-actor', 'staff')
            .send(cancel)
            .expect(200),
        ),
      );
      expect(
        await fixture.prisma.audit_logs.count({
          where: { resource_id: plan.id, action: 'contractor.plan.cancel' },
        }),
      ).toBe(1);
      const after = await request(http())
        .get(`${projectPath}/contractor-plans`)
        .set('x-fixture-actor', 'owner')
        .expect(200);
      expect(JSON.stringify(after.body)).toContain('CANCELLED');
      expect(JSON.stringify(after.body)).not.toContain(
        'Private cancellation reason',
      );
      expect(
        await fixture.prisma.user_notifications.count({
          where: { user_id: { in: [fixtureIds.owner, fixtureIds.staff] } },
        }),
      ).toBe(0);
    });
    it('rejects foreign-organization roster choices, cursors and project reads', async () => {
      const foreign = await fixture.prisma.contractor_roster.create({
        data: {
          id: randomUUID(),
          organization_id: fixtureIds.otherOrg,
          request_key: randomUUID(),
          input_hash: 'fixture-only',
          name: 'Foreign fixture',
          trade: 'Trade',
          city: 'Other city',
          created_by: fixtureIds.other,
          internal_review: 'REVIEWED',
          review_note: 'Other operator note',
        },
      });
      await request(http())
        .post(`${projectPath}/contractor-plans`)
        .set('x-fixture-actor', 'staff')
        .send({ requestKey: randomUUID(), contractorId: foreign.id })
        .expect(404);
      await request(http())
        .get(rosterPath)
        .query({ cursor: foreign.id })
        .set('x-fixture-actor', 'staff')
        .expect(404);
      await request(http())
        .get(`${projectPath}/contractor-plans`)
        .set('x-fixture-actor', 'other')
        .expect(403);
      const options = await request(http())
        .get(`${projectPath}/contractor-options`)
        .set('x-fixture-actor', 'staff')
        .expect(200);
      expect(JSON.stringify(options.body)).not.toContain('Foreign fixture');
    });
    it('rolls creation and plan/audit mutations back when audit persistence fails', async () => {
      const key = details();
      const createFailure = failAudit('contractor.roster.create');
      await request(http())
        .post(rosterPath)
        .set('x-fixture-actor', 'staff')
        .send(key)
        .expect(500);
      createFailure.mockRestore();
      expect(
        await fixture.prisma.contractor_roster.count({
          where: { organization_id: fixtureIds.org },
        }),
      ).toBe(0);
      const row = await reviewed();
      const planFailure = failAudit('contractor.plan.create');
      await request(http())
        .post(`${projectPath}/contractor-plans`)
        .set('x-fixture-actor', 'staff')
        .send({ requestKey: randomUUID(), contractorId: row.id })
        .expect(500);
      planFailure.mockRestore();
      expect(
        await fixture.prisma.contractor_plans.count({
          where: { project_id: fixtureIds.project },
        }),
      ).toBe(0);
      const reviewFailure = failAudit('contractor.roster.update');
      await request(http())
        .patch(`${rosterPath}/${row.id}`)
        .set('x-fixture-actor', 'staff')
        .send({ expectedRevision: row.revision, name: 'Changed name' })
        .expect(500);
      reviewFailure.mockRestore();
      expect(
        (
          await fixture.prisma.contractor_roster.findUniqueOrThrow({
            where: { id: row.id },
          })
        ).name,
      ).toBe('Fixture mason');
    });
    it('serializes deactivation against planning and withdraws stale internal review after identity changes', async () => {
      const row = await reviewed();
      const [plan, inactive] = await Promise.all([
        request(http())
          .post(`${projectPath}/contractor-plans`)
          .set('x-fixture-actor', 'staff')
          .send({ requestKey: randomUUID(), contractorId: row.id }),
        request(http())
          .patch(`${rosterPath}/${row.id}`)
          .set('x-fixture-actor', 'staff')
          .send({ expectedRevision: row.revision, status: 'INACTIVE' }),
      ]);
      expect(inactive.status).toBe(200);
      expect([201, 409]).toContain(plan.status);
      expect(
        await fixture.prisma.contractor_plans.count({
          where: { project_id: fixtureIds.project },
        }),
      ).toBe(plan.status === 201 ? 1 : 0);
      const changed = await request(http())
        .patch(`${rosterPath}/${row.id}`)
        .set('x-fixture-actor', 'staff')
        .send({
          expectedRevision: row.revision + 1,
          name: 'Updated fixture name',
        })
        .expect(200);
      expect((changed.body as Row).internalReview).toBe('NOT_REVIEWED');
    });
  },
);
