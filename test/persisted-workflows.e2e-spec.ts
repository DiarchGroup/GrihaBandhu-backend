import { ProjectAccessResolver } from '../src/infrastructure/authorization/project-access-resolver.service';
import { AuditLogService } from '../src/infrastructure/audit/audit-log.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { OrganizationMembershipService } from '../src/infrastructure/authorization/organization-membership.service';
import { ProjectRoleResolver } from '../src/infrastructure/authorization/project-role-resolver.service';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createWorkflowsFixture, fixtureIds } from './fixtures/workflows';
import { DocumentsService } from '../src/modules/documents/documents.service';
import { PlannerJobsService } from '../src/modules/ai-planner/planner-jobs.service';
import { ConfigService } from '@nestjs/config';
const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite(
  'persisted project workflows with isolated PostgreSQL, Nest and disk',
  () => {
    let fixture: Awaited<ReturnType<typeof createWorkflowsFixture>>;
    const pdf = Buffer.from('%PDF-1.4\nSynthetic fixture document\n%%EOF');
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
    const base = `/api/v1/projects/${fixtureIds.project}`;
    function upload(key = randomUUID(), supersedesId?: string) {
      const req = request(http())
        .post(`${base}/documents`)
        .set('x-fixture-actor', 'staff')
        .field('title', 'Site agreement')
        .field('requestKey', key);
      if (supersedesId) req.field('supersedesId', supersedesId);
      return req.attach('file', pdf, {
        filename: 'agreement.pdf',
        contentType: 'application/pdf',
      });
    }
    it('rejects unauthenticated, insufficient-permission and cross-project document access', async () => {
      await request(http()).get(`${base}/documents`).expect(401);
      await request(http())
        .post(`${base}/documents`)
        .set('x-fixture-actor', 'owner')
        .expect(403);
      await request(http())
        .get(`${base}/documents`)
        .set('x-fixture-actor', 'other')
        .expect(403);
      const created = await upload().expect(201);
      const row = created.body as { id: string };
      await request(http())
        .get(
          `/api/v1/projects/${fixtureIds.otherProject}/documents/${row.id}/file`,
        )
        .set('x-fixture-actor', 'other')
        .expect(404);
      await request(http())
        .patch(`${base}/documents/${row.id}/review`)
        .set('x-fixture-actor', 'owner')
        .send({ status: 'Approved', note: 'Not permitted' })
        .expect(403);
    });
    it('manages real construction milestones with idempotent create and atomic audit', async () => {
      const endpoint = `${base}/milestones`;
      const payload = {
        title: 'Roof slab',
        date_label: '12 Nov 2026',
        status: 'Upcoming',
        sort_order: 1,
        requestKey: randomUUID(),
      };
      await request(http())
        .post(endpoint)
        .set('x-fixture-actor', 'owner')
        .send(payload)
        .expect(403);
      const responses = await Promise.all(
        [1, 2].map(() =>
          request(http())
            .post(endpoint)
            .set('x-fixture-actor', 'staff')
            .send(payload)
            .expect(201),
        ),
      );
      const id = (responses[0].body as { id: string }).id;
      expect((responses[1].body as { id: string }).id).toBe(id);
      expect(
        await fixture.prisma.milestones.count({
          where: { project_id: fixtureIds.project },
        }),
      ).toBe(1);
      expect(
        await fixture.prisma.audit_logs.count({
          where: { resource_id: id, action: 'milestone.create' },
        }),
      ).toBe(1);
      await request(http())
        .post(endpoint)
        .set('x-fixture-actor', 'staff')
        .send({ ...payload, title: 'Different' })
        .expect(409);
      await request(http())
        .get(`${endpoint}/${id}`)
        .set('x-fixture-actor', 'other')
        .expect(403);
      const audit = fixture.app.get(AuditLogService);
      const failed = jest
        .spyOn(audit, 'record')
        .mockRejectedValueOnce(new Error('fixture audit unavailable'));
      await request(http())
        .patch(`${endpoint}/${id}`)
        .set('x-fixture-actor', 'staff')
        .send({ status: 'Done' })
        .expect(500);
      expect(
        (await fixture.prisma.milestones.findUniqueOrThrow({ where: { id } }))
          .status,
      ).toBe('Upcoming');
      failed.mockRestore();
      await request(http())
        .patch(`${endpoint}/${id}`)
        .set('x-fixture-actor', 'staff')
        .send({ status: 'Active' })
        .expect(200);
      await request(http())
        .delete(`${endpoint}/${id}`)
        .set('x-fixture-actor', 'staff')
        .expect(200);
      expect(await fixture.prisma.milestones.count({ where: { id } })).toBe(0);
    });
    it('persists bytes, safely downloads and idempotently handles repeated uploads', async () => {
      const key = randomUUID();
      const first = await upload(key).expect(201);
      const row = first.body as {
        id: string;
        downloadPath: string;
        status: string;
      };
      const duplicate = await upload(key).expect(201);
      expect((duplicate.body as { id: string }).id).toBe(row.id);
      expect(await fixture.prisma.project_documents.count()).toBe(1);
      const file = await request(http())
        .get(row.downloadPath)
        .set('x-fixture-actor', 'owner')
        .expect(200);
      expect(file.headers['content-disposition']).toContain('attachment;');
      expect(file.body as Buffer).toEqual(pdf);
      const list = await request(http())
        .get(`${base}/documents`)
        .set('x-fixture-actor', 'owner')
        .expect(200);
      expect(list.body as unknown[]).toHaveLength(1);
      await request(http())
        .post(`${base}/documents`)
        .set('x-fixture-actor', 'staff')
        .field('title', 'Changed title')
        .field('requestKey', key)
        .attach('file', pdf, {
          filename: 'agreement.pdf',
          contentType: 'application/pdf',
        })
        .expect(409);
    });
    it('rejects disguised/oversize files and does not create a row when storage fails', async () => {
      await request(http())
        .post(`${base}/documents`)
        .set('x-fixture-actor', 'staff')
        .field('title', 'Unsafe')
        .field('requestKey', randomUUID())
        .attach('file', Buffer.from('<script>alert(1)</script>'), {
          filename: 'fake.pdf',
          contentType: 'application/pdf',
        })
        .expect(400);
      await request(http())
        .post(`${base}/documents`)
        .set('x-fixture-actor', 'staff')
        .field('title', 'Oversize')
        .field('requestKey', randomUUID())
        .attach('file', Buffer.alloc(5 * 1024 * 1024 + 1), {
          filename: 'big.pdf',
          contentType: 'application/pdf',
        })
        .expect(413);
      fixture.control.failPut = true;
      await upload().expect(503);
      expect(await fixture.prisma.project_documents.count()).toBe(0);
    });
    it('keeps immutable reviews and versions, rejects stale replacement and emits one private notification', async () => {
      const first = await upload().expect(201);
      const id = (first.body as { id: string }).id;
      await request(http())
        .patch(`${base}/documents/${id}/review`)
        .set('x-fixture-actor', 'reviewer')
        .send({
          status: 'Approved',
          note: 'Reviewed drawing set and agreement.',
        })
        .expect(200);
      await request(http())
        .patch(`${base}/documents/${id}/review`)
        .set('x-fixture-actor', 'reviewer')
        .send({
          status: 'Approved',
          note: 'Reviewed drawing set and agreement.',
        })
        .expect(200);
      await request(http())
        .patch(`${base}/documents/${id}/review`)
        .set('x-fixture-actor', 'reviewer')
        .send({ status: 'Rejected', note: 'Changing history is forbidden' })
        .expect(409);
      const second = await upload(randomUUID(), id).expect(201);
      expect(second.body as unknown).toMatchObject({
        version: 2,
        status: 'Pending',
        reviewNote: null,
      });
      await upload(randomUUID(), id).expect(409);
      const inbox = await request(http())
        .get('/api/v1/notifications')
        .set('x-fixture-actor', 'staff')
        .expect(200);
      const data = inbox.body as { items: { id: string }[]; unread: number };
      expect(data.items).toHaveLength(1);
      expect(data.unread).toBe(1);
      await request(http())
        .patch(`/api/v1/notifications/${data.items[0].id}/read`)
        .set('x-fixture-actor', 'owner')
        .expect(404);
      await request(http())
        .patch(`/api/v1/notifications/${data.items[0].id}/read`)
        .set('x-fixture-actor', 'staff')
        .expect(200);
      await request(http())
        .patch(`/api/v1/notifications/${data.items[0].id}/read`)
        .set('x-fixture-actor', 'staff')
        .expect(200);
      expect(
        await fixture.prisma.audit_logs.count({
          where: { action: 'document.review' },
        }),
      ).toBe(1);
    });
    it('rolls upload and review back if audit fails; notifications obey persisted preference', async () => {
      const service = fixture.app.get(DocumentsService);
      await expect(
        service.upload(
          fixtureIds.project,
          scope,
          { requestKey: randomUUID(), title: 'Rollback' },
          {
            buffer: pdf,
            originalname: 'file.pdf',
            mimetype: 'application/pdf',
          },
          'missing-fixture-actor',
        ),
      ).rejects.toThrow();
      expect(await fixture.prisma.project_documents.count()).toBe(0);
      const first = await upload().expect(201);
      const id = (first.body as { id: string }).id;
      await expect(
        service.review(
          fixtureIds.project,
          id,
          scope,
          { status: 'Approved', note: 'This audit should fail' },
          'missing-fixture-actor',
        ),
      ).rejects.toThrow();
      expect(
        (
          await fixture.prisma.project_documents.findUniqueOrThrow({
            where: { id },
          })
        ).status,
      ).toBe('Pending');
      await request(http())
        .patch('/api/v1/account/preferences')
        .set('x-fixture-actor', 'staff')
        .send({ inAppNotifications: false })
        .expect(200);
      await request(http())
        .patch(`${base}/documents/${id}/review`)
        .set('x-fixture-actor', 'reviewer')
        .send({
          status: 'Approved',
          note: 'A persisted approval without inbox delivery',
        })
        .expect(200);
      expect(
        await fixture.prisma.user_notifications.count({
          where: { user_id: fixtureIds.staff },
        }),
      ).toBe(0);
    });
    it('enforces activity opt-out, tenant attribution, private export and scoped history clearing', async () => {
      await request(http())
        .post('/api/v1/user-action/sessions/start')
        .set('x-fixture-actor', 'owner')
        .send({ organizationId: fixtureIds.otherOrg })
        .expect(403);
      await request(http())
        .post('/api/v1/user-action/sessions/start')
        .set('x-fixture-actor', 'owner')
        .send({ projectId: fixtureIds.otherProject })
        .expect(404);
      await request(http())
        .post('/api/v1/user-action/sessions/start')
        .set('x-fixture-actor', 'owner')
        .send({ projectId: fixtureIds.project })
        .expect(201);
      await request(http())
        .post('/api/v1/user-action/sessions/start')
        .set('x-fixture-actor', 'other')
        .send({ projectId: fixtureIds.otherProject })
        .expect(201);
      await request(http())
        .patch('/api/v1/account/preferences')
        .set('x-fixture-actor', 'owner')
        .send({ analyticsEnabled: false, userId: fixtureIds.other })
        .expect(400);
      await request(http())
        .patch('/api/v1/account/preferences')
        .set('x-fixture-actor', 'owner')
        .send({ analyticsEnabled: false })
        .expect(200);
      const suppressed = await request(http())
        .post('/api/v1/user-action/sessions/start')
        .set('x-fixture-actor', 'owner')
        .send({ projectId: fixtureIds.project })
        .expect(201);
      expect(suppressed.body as unknown).toMatchObject({
        tracking: false,
        sessionId: null,
      });
      const exported = await request(http())
        .get('/api/v1/account/export')
        .set('x-fixture-actor', 'owner')
        .expect(200);
      expect(JSON.stringify(exported.body)).toContain(
        'owner@workflow-fixture.example',
      );
      expect(JSON.stringify(exported.body)).not.toContain(
        'other@workflow-fixture.example',
      );
      await request(http())
        .delete('/api/v1/account/activity')
        .set('x-fixture-actor', 'owner')
        .expect(200);
      expect(
        await fixture.prisma.user_sessions.count({
          where: { user_id: fixtureIds.owner },
        }),
      ).toBe(0);
      expect(
        await fixture.prisma.user_sessions.count({
          where: { user_id: fixtureIds.other },
        }),
      ).toBe(1);
    });
    it('persists, claims once, completes and reloads a job with a saved drawing and notification', async () => {
      const key = randomUUID();
      const first = await request(http())
        .post(`${base}/ai-planner/jobs/generate`)
        .set('x-fixture-actor', 'owner')
        .send({ ...preferences, requestKey: key })
        .expect(202);
      const id = (first.body as { id: string }).id;
      await request(http())
        .post(`${base}/ai-planner/jobs/generate`)
        .set('x-fixture-actor', 'owner')
        .send({ requestKey: key, ...preferences })
        .expect(202);
      await request(http())
        .post(`${base}/ai-planner/jobs/generate`)
        .set('x-fixture-actor', 'owner')
        .send({ ...preferences, bhk: '3', requestKey: key })
        .expect(409);
      const secondWorker = new PlannerJobsService(
        fixture.prisma,
        fixture.app.get(ProjectAccessResolver),
        fixture.planner,
        fixture.app.get(AuditLogService),
        fixture.app.get(NotificationsService),
        new ConfigService(),
        fixture.app.get(OrganizationMembershipService),
        fixture.app.get(ProjectRoleResolver),
      );
      await Promise.all([fixture.jobs.pollOnce(), secondWorker.pollOnce()]);
      secondWorker.onModuleDestroy();
      const job = await request(http())
        .get(`${base}/ai-planner/jobs/${id}`)
        .set('x-fixture-actor', 'owner')
        .expect(200);
      expect(job.body as unknown).toMatchObject({
        status: 'SUCCEEDED',
        result: { sessionId: expect.any(String) as string },
      });
      expect(fixture.control.planCalls).toBe(1);
      expect(fixture.control.drawingCalls).toBe(1);
      expect(await fixture.prisma.planner_images.count()).toBe(1);
      expect(
        await fixture.prisma.user_notifications.count({
          where: { user_id: fixtureIds.owner },
        }),
      ).toBe(1);
      await request(http())
        .get(`${base}/ai-planner/jobs/${id}`)
        .set('x-fixture-actor', 'staff')
        .expect(404);
    });
    it('rechecks revoked project permission before any provider call', async () => {
      const job = await fixture.jobs.enqueue(
        fixtureIds.project,
        scope,
        { ...preferences, requestKey: randomUUID() },
        'GENERATE',
        fixtureIds.owner,
      );
      await fixture.prisma.user_project_roles.updateMany({
        where: { user_id: fixtureIds.owner, project_id: fixtureIds.project },
        data: { revoked_at: new Date() },
      });
      await fixture.jobs.pollOnce();
      expect(
        (
          await fixture.prisma.planner_jobs.findUniqueOrThrow({
            where: { id: job.id },
          })
        ).status,
      ).toBe('FAILED');
      expect(fixture.control.planCalls).toBe(0);
      await fixture.prisma.user_project_roles.updateMany({
        where: { user_id: fixtureIds.owner, project_id: fixtureIds.project },
        data: { revoked_at: null },
      });
    });
    it('retries authorization outages before provider execution without replaying paid work', async () => {
      const membership = fixture.app.get(OrganizationMembershipService);
      const lookup = jest
        .spyOn(membership, 'hasPermission')
        .mockRejectedValueOnce(new Error('fixture lookup unavailable'));
      const job = await fixture.jobs.enqueue(
        fixtureIds.project,
        scope,
        { ...preferences, requestKey: randomUUID() },
        'GENERATE',
        fixtureIds.staff,
      );
      await fixture.jobs.pollOnce();
      expect(fixture.control.planCalls).toBe(0);
      expect(
        await fixture.prisma.planner_jobs.findUniqueOrThrow({
          where: { id: job.id },
        }),
      ).toMatchObject({
        status: 'QUEUED',
        error_code: 'authorization_unavailable',
      });
      await fixture.prisma.planner_jobs.update({
        where: { id: job.id },
        data: { lease_expires_at: new Date(0) },
      });
      await fixture.jobs.pollOnce();
      expect(fixture.control.planCalls).toBe(1);
      expect(
        (
          await fixture.jobs.get(
            fixtureIds.project,
            job.id,
            scope,
            fixtureIds.staff,
          )
        ).status,
      ).toBe('SUCCEEDED');
      lookup.mockRestore();
    });
    it('reconciles interrupted persisted work without repeating provider calls', async () => {
      const job = await fixture.jobs.enqueue(
        fixtureIds.project,
        scope,
        { ...preferences, requestKey: randomUUID() },
        'GENERATE',
        fixtureIds.owner,
      );
      await fixture.prisma.planner_jobs.update({
        where: { id: job.id },
        data: { status: 'UNCERTAIN', lease_token: 'interrupted-token' },
      });
      await fixture.planner.generate(
        fixtureIds.project,
        scope,
        { ...preferences, sessionId: job.sessionId },
        fixtureIds.owner,
        { id: job.id, token: 'interrupted-token' },
      );
      const calls = fixture.control.planCalls;
      const recovered = await fixture.jobs.get(
        fixtureIds.project,
        job.id,
        scope,
        fixtureIds.owner,
      );
      expect(recovered.status).toBe('SUCCEEDED');
      expect(fixture.control.planCalls).toBe(calls);
    });
    it('does not replay uncertain calls, and fences late output after the owner closes a job', async () => {
      let release!: () => void;
      fixture.control.hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      const job = await fixture.jobs.enqueue(
        fixtureIds.project,
        scope,
        { ...preferences, requestKey: randomUUID() },
        'GENERATE',
        fixtureIds.owner,
      );
      const run = fixture.jobs.pollOnce();
      for (
        let attempt = 0;
        attempt < 100 && !fixture.control.planCalls;
        attempt++
      )
        await new Promise((resolve) => setTimeout(resolve, 5));
      await fixture.prisma.planner_jobs.update({
        where: { id: job.id },
        data: { status: 'UNCERTAIN' },
      });
      await fixture.jobs.closeUncertain(
        fixtureIds.project,
        job.id,
        scope,
        fixtureIds.owner,
      );
      release();
      await run;
      expect(
        (
          await fixture.prisma.planner_jobs.findUniqueOrThrow({
            where: { id: job.id },
          })
        ).status,
      ).toBe('CANCELLED');
      expect(
        (
          await fixture.prisma.planner_sessions.findUniqueOrThrow({
            where: { id: job.sessionId },
          })
        ).result_json,
      ).toBe('{}');
      await fixture.jobs.pollOnce();
      expect(fixture.control.planCalls).toBe(1);
    });
  },
);
