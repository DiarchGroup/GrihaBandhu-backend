import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AuditLogService } from '../src/infrastructure/audit/audit-log.service';
import { createWorkflowsFixture, fixtureIds } from './fixtures/workflows';

const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite(
  'independent persisted consultation, proposal and franchise acceptance',
  () => {
    let fixture: Awaited<ReturnType<typeof createWorkflowsFixture>>;
    const base = `/api/v1/projects/${fixtureIds.project}/workflows`;
    const http = () => fixture.app.getHttpServer();
    beforeAll(async () => {
      fixture = await createWorkflowsFixture(url!);
    });
    beforeEach(async () => {
      await fixture.reset();
      await request(http())
        .post('/api/v1/fixture/workflow-seed')
        .set('x-fixture-actor', 'staff')
        .expect(201);
    });
    afterEach(() => {
      jest.restoreAllMocks();
    });
    afterAll(async () => {
      await fixture.reset();
      await fixture.close();
    });
    const consultation = () => ({
      requestKey: randomUUID(),
      mode: 'SITE',
      note: 'Synthetic site consultation request.',
      location: 'Fixture site only',
    });
    const proposal = () => ({
      requestKey: randomUUID(),
      estimateVersionId: 'wf-estimate-version-a',
      title: 'Fixture scope',
      scopeText: 'Recorded fixture construction scope.',
      exclusionsText: 'No payment or legal signature is created.',
    });

    it('enforces identity/scope and idempotently records one consultation request', async () => {
      await request(http()).get(`${base}/consultations`).expect(401);
      await request(http())
        .get(`${base}/consultations`)
        .set('x-fixture-actor', 'other')
        .expect(403);
      const payload = consultation();
      const replies = await Promise.all(
        [0, 1].map(() =>
          request(http())
            .post(`${base}/consultations`)
            .set('x-fixture-actor', 'owner')
            .send(payload)
            .expect(201),
        ),
      );
      const id = (replies[0].body as { id: string }).id;
      expect((replies[1].body as { id: string }).id).toBe(id);
      expect(
        await fixture.prisma.project_consultations.count({
          where: { project_id: fixtureIds.project },
        }),
      ).toBe(1);
      expect(
        await fixture.prisma.audit_logs.count({
          where: { resource_id: id, action: 'consultation.request' },
        }),
      ).toBe(1);
      await request(http())
        .post(`${base}/consultations`)
        .set('x-fixture-actor', 'owner')
        .send({ ...payload, note: 'Different submitted details.' })
        .expect(409);
      await request(http())
        .patch(`${base}/consultations/${id}`)
        .set('x-fixture-actor', 'owner')
        .send({
          expectedRevision: 0,
          status: 'CANCELLED',
          note: 'An owner cannot pretend to be staff.',
        })
        .expect(403);
    });

    it('serializes overlapping schedules and keeps assessment changes atomic with audit', async () => {
      const ids: string[] = [];
      for (let n = 0; n < 2; n++) {
        const response = await request(http())
          .post(`${base}/consultations`)
          .set('x-fixture-actor', 'owner')
          .send(consultation())
          .expect(201);
        ids.push((response.body as { id: string }).id);
      }
      const schedule = {
        expectedRevision: 0,
        status: 'SCHEDULED',
        scheduledAt: '2027-01-10T09:00:00Z',
        timezone: 'Asia/Kolkata',
        durationMinutes: 60,
        note: 'Manually recorded fixture appointment.',
      };
      const responses = await Promise.all(
        ids.map((id) =>
          request(http())
            .patch(`${base}/consultations/${id}`)
            .set('x-fixture-actor', 'staff')
            .send(schedule),
        ),
      );
      expect(responses.map((result) => result.status).sort()).toEqual([
        200, 409,
      ]);
      const saved = responses.find((result) => result.status === 200)!.body as {
        id: string;
        revision: number;
      };
      const completion = {
        expectedRevision: saved.revision,
        status: 'COMPLETED',
        attendance: 'PRESENT',
        note: 'Staff recorded fixture visit complete.',
        assessment: {
          siteAccess: 'Fixture access observed.',
          measurements: '10 by 12 feet, reported only.',
          observations: 'Synthetic acceptance observation.',
        },
      };
      const audit = jest
        .spyOn(fixture.app.get(AuditLogService), 'record')
        .mockRejectedValueOnce(new Error('fixture audit failed'));
      await request(http())
        .patch(`${base}/consultations/${saved.id}`)
        .set('x-fixture-actor', 'staff')
        .send(completion)
        .expect(500);
      expect(
        await fixture.prisma.project_consultations.findUniqueOrThrow({
          where: { id: saved.id },
        }),
      ).toMatchObject({
        status: 'SCHEDULED',
        revision: saved.revision,
        attendance: null,
      });
      audit.mockRestore();
      await request(http())
        .patch(`${base}/consultations/${saved.id}`)
        .set('x-fixture-actor', 'staff')
        .send(completion)
        .expect(200);
      const listed = await request(http())
        .get(`${base}/consultations`)
        .set('x-fixture-actor', 'owner')
        .expect(200);
      expect((listed.body as { items: object[] }).items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: saved.id,
            status: 'COMPLETED',
            attendance: 'PRESENT',
            assessment: completion.assessment,
          }),
        ]),
      );
      await request(http())
        .patch(`${base}/consultations/${saved.id}`)
        .set('x-fixture-actor', 'staff')
        .send({ ...completion, expectedRevision: saved.revision + 1 })
        .expect(409);
    });

    it('hides drafts until publication and requires an assigned homeowner for a scope decision', async () => {
      const payload = proposal();
      await request(http())
        .post(`${base}/proposals`)
        .set('x-fixture-actor', 'owner')
        .send(payload)
        .expect(403);
      const draft = await request(http())
        .post(`${base}/proposals`)
        .set('x-fixture-actor', 'staff')
        .send(payload)
        .expect(201);
      const record = draft.body as { id: string; revision: number };
      const before = await request(http())
        .get(`${base}/proposals`)
        .set('x-fixture-actor', 'owner')
        .expect(200);
      expect((before.body as { items: object[] }).items).toEqual([]);
      await request(http())
        .get(`${base}/proposals?cursor=${record.id}`)
        .set('x-fixture-actor', 'owner')
        .expect(404);
      const publish = await request(http())
        .post(`${base}/proposals/${record.id}/publish`)
        .set('x-fixture-actor', 'staff')
        .send({ expectedRevision: record.revision })
        .expect(201);
      const published = publish.body as { revision: number };
      const visible = await request(http())
        .get(`${base}/proposals`)
        .set('x-fixture-actor', 'owner')
        .expect(200);
      expect(
        (visible.body as { items: { id: string }[] }).items.map(
          (row) => row.id,
        ),
      ).toEqual([record.id]);
      const decision = {
        expectedRevision: published.revision,
        status: 'CHANGES_REQUESTED',
        note: 'Please revise the included fixture scope.',
      };
      await request(http())
        .patch(`${base}/proposals/${record.id}/decision`)
        .set('x-fixture-actor', 'staff')
        .send(decision)
        .expect(403);
      const result = await request(http())
        .patch(`${base}/proposals/${record.id}/decision`)
        .set('x-fixture-actor', 'owner')
        .send(decision)
        .expect(200);
      expect(result.body as object).toMatchObject({
        status: 'CHANGES_REQUESTED',
        decidedBy: fixtureIds.owner,
      });
      const next = await request(http())
        .post(`${base}/proposals`)
        .set('x-fixture-actor', 'staff')
        .send({ ...proposal(), supersedesId: record.id })
        .expect(201);
      expect(next.body as object).toMatchObject({
        version: 2,
        status: 'DRAFT',
        groupId: record.id,
      });
      expect(
        (
          await fixture.prisma.project_proposals.findUniqueOrThrow({
            where: { id: record.id },
          })
        ).status,
      ).toBe('CHANGES_REQUESTED');
    });

    it('rejects a stale BOQ snapshot at publication instead of approving an outdated scope', async () => {
      const response = await request(http())
        .post(`${base}/proposals`)
        .set('x-fixture-actor', 'staff')
        .send(proposal())
        .expect(201);
      const draft = response.body as { id: string; revision: number };
      await fixture.prisma.estimate_versions.create({
        data: {
          id: randomUUID(),
          project_id: fixtureIds.project,
          estimate_id: 'wf-estimate-a',
          snapshot_version: 2,
          subtotal_inr: 10000,
          cgst_inr: 900,
          sgst_inr: 900,
          igst_inr: 0,
          gst_inr: 1800,
          grand_total_inr: 11800,
          items_snapshot_json: [],
          created_by: fixtureIds.staff,
        },
      });
      await request(http())
        .post(`${base}/proposals/${draft.id}/publish`)
        .set('x-fixture-actor', 'staff')
        .send({ expectedRevision: draft.revision })
        .expect(409);
      expect(
        (
          await fixture.prisma.project_proposals.findUniqueOrThrow({
            where: { id: draft.id },
          })
        ).status,
      ).toBe('DRAFT');
    });

    it('captures one public franchise application and restricts persisted triage/funnel to platform staff', async () => {
      const beforeOutbox = await fixture.prisma.contact_crm_outbox.count();
      const payload = {
        idempotencyKey: randomUUID(),
        name: 'Independent fixture applicant',
        phone: '9999999998',
        city: 'Fixture city',
      };
      const replies = await Promise.all(
        [0, 1].map(() =>
          request(http())
            .post('/api/v1/franchise/applications')
            .send(payload)
            .expect(201),
        ),
      );
      const id = (replies[0].body as { reference: string }).reference;
      expect((replies[1].body as { reference: string }).reference).toBe(id);
      expect(await fixture.prisma.franchise_applications.count()).toBe(1);
      await request(http())
        .post('/api/v1/franchise/applications')
        .send({ ...payload, city: 'Changed fixture city' })
        .expect(409);
      await request(http())
        .get('/api/v1/franchise/reviews')
        .set('x-fixture-actor', 'staff')
        .expect(403);
      const input = {
        expectedRevision: 0,
        status: 'INFORMATION_REQUIRED',
        note: 'Internal record; no message was sent.',
        qualification: {
          budgetRange: 'Reported 20 lakh, unverified',
          territory: 'Requested fixture territory',
          experience: 'Self-reported fixture experience',
        },
      };
      await request(http())
        .patch(`/api/v1/franchise/reviews/${id}`)
        .set('x-fixture-actor', 'platform')
        .send(input)
        .expect(200);
      await request(http())
        .patch(`/api/v1/franchise/reviews/${id}`)
        .set('x-fixture-actor', 'platform')
        .send(input)
        .expect(409);
      await request(http())
        .get(`/api/v1/franchise/reviews/${id}/history`)
        .set('x-fixture-actor', 'staff')
        .expect(403);
      const history = await request(http())
        .get(`/api/v1/franchise/reviews/${id}/history`)
        .set('x-fixture-actor', 'platform')
        .expect(200);
      const events = (
        history.body as { items: { before: unknown; after: unknown }[] }
      ).items;
      expect(events).toHaveLength(1);
      expect(events[0].before).toMatchObject({ status: 'NEW', revision: 0 });
      expect(events[0].after).toMatchObject({
        status: 'INFORMATION_REQUIRED',
        note: input.note,
        revision: 1,
      });
      const funnel = await request(http())
        .get('/api/v1/franchise/reviews/funnel')
        .set('x-fixture-actor', 'platform')
        .expect(200);
      expect(funnel.body as object).toMatchObject({
        total: 1,
        statuses: { INFORMATION_REQUIRED: 1, NEW: 0 },
      });
      expect(await fixture.prisma.contact_crm_outbox.count()).toBe(
        beforeOutbox,
      );
    });
  },
);
