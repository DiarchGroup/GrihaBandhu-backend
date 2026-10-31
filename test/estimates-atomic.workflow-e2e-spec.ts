import request from 'supertest';
import { AuditLogService } from '../src/infrastructure/audit/audit-log.service';
import { createWorkflowsFixture, fixtureIds } from './fixtures/workflows';
const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite('atomic estimate lifecycle with isolated HTTP/PostgreSQL', () => {
  let fixture: Awaited<ReturnType<typeof createWorkflowsFixture>>;
  const base = `/api/v1/projects/${fixtureIds.project}/estimates`;
  beforeAll(async () => {
    fixture = await createWorkflowsFixture(url!);
  });
  beforeEach(async () => {
    await fixture.reset();
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    if (fixture) {
      await fixture.reset();
      await fixture.close();
    }
  });
  const http = () => fixture.app.getHttpServer();
  async function draft() {
    const created = await request(http())
      .post(base)
      .set('x-fixture-actor', 'staff')
      .send({})
      .expect(201);
    const id = (created.body as { id: string }).id;
    const item = await request(http())
      .post(`${base}/${id}/items`)
      .set('x-fixture-actor', 'staff')
      .send({
        customLabel: 'Foundation',
        customCategory: 'Structure',
        customUnit: 'lot',
        customRateInr: 100,
        quantity: 2,
      })
      .expect(201);
    return {
      id,
      lineId: (item.body as { items: { id: string }[] }).items[0].id,
    };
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
          ? Promise.reject(new Error('Synthetic audit outage'))
          : record(input, client),
      );
  }
  it('rolls publish and immutable snapshot back together when its audit fails', async () => {
    const { id } = await draft();
    const spy = failAudit('estimate.publish');
    await request(http())
      .post(`${base}/${id}/publish`)
      .set('x-fixture-actor', 'staff')
      .send({})
      .expect(500);
    spy.mockRestore();
    expect(
      (await fixture.prisma.estimates.findUniqueOrThrow({ where: { id } }))
        .status,
    ).toBe('DRAFT');
    expect(
      await fixture.prisma.estimate_versions.count({
        where: { estimate_id: id },
      }),
    ).toBe(0);
    expect(
      await fixture.prisma.audit_logs.count({
        where: {
          project_id: fixtureIds.project,
          action: 'estimate.version.create',
        },
      }),
    ).toBe(0);
    await request(http())
      .post(`${base}/${id}/publish`)
      .set('x-fixture-actor', 'staff')
      .send({})
      .expect(201);
    expect(
      await fixture.prisma.estimate_versions.count({
        where: { estimate_id: id },
      }),
    ).toBe(1);
  });
  it('rolls approval, BOQ freeze, snapshot, optional payment milestone and audit back together', async () => {
    const { id, lineId } = await draft();
    await request(http())
      .post(`${base}/${id}/publish`)
      .set('x-fixture-actor', 'staff')
      .send({})
      .expect(201);
    const spy = failAudit('estimate.approve');
    await request(http())
      .post(`${base}/${id}/approve`)
      .set('x-fixture-actor', 'owner')
      .send({ createPaymentMilestones: true })
      .expect(500);
    spy.mockRestore();
    expect(
      (await fixture.prisma.estimates.findUniqueOrThrow({ where: { id } }))
        .status,
    ).toBe('PUBLISHED');
    expect(
      (
        await fixture.prisma.boq_lines.findUniqueOrThrow({
          where: { id: lineId },
        })
      ).status,
    ).toBe('DRAFT');
    expect(
      await fixture.prisma.estimate_versions.count({
        where: { estimate_id: id },
      }),
    ).toBe(1);
    expect(
      await fixture.prisma.payment_milestones.count({
        where: { project_id: fixtureIds.project },
      }),
    ).toBe(0);
    expect(
      await fixture.prisma.audit_logs.count({
        where: {
          project_id: fixtureIds.project,
          action: 'payment_milestone.create',
        },
      }),
    ).toBe(0);
    const approved = await request(http())
      .post(`${base}/${id}/approve`)
      .set('x-fixture-actor', 'owner')
      .send({ createPaymentMilestones: true })
      .expect(201);
    expect(
      (
        approved.body as {
          paymentMilestone: { amount_inr: number; status: string };
        }
      ).paymentMilestone,
    ).toMatchObject({ amount_inr: 236, status: 'Locked' });
    expect(
      (await fixture.prisma.estimates.findUniqueOrThrow({ where: { id } }))
        .status,
    ).toBe('USER_APPROVED');
    expect(
      await fixture.prisma.estimate_versions.count({
        where: { estimate_id: id },
      }),
    ).toBe(2);
    expect(
      await fixture.prisma.payment_milestones.count({
        where: { project_id: fixtureIds.project },
      }),
    ).toBe(1);
  });
  it('rolls imported rate book and nested items back when audit fails', async () => {
    const spy = failAudit('estimate.rate_book.import');
    await request(http())
      .post(`${base}/rate-books`)
      .set('x-fixture-actor', 'staff')
      .send({
        version: 'atomic-fixture-only',
        sourceCategory: 'SUPPLIER_QUOTE',
        location: 'Fixture city',
        effectiveDate: '2026-10-31',
        items: [
          {
            assemblyCode: 'RCC_M25',
            label: 'Fixture concrete',
            unit: 'cum',
            sourceItemCode: 'FIXTURE-ONLY',
            baseRateInr: 100,
          },
        ],
      })
      .expect(500);
    spy.mockRestore();
    expect(
      await fixture.prisma.estimate_rate_books.count({
        where: {
          organization_id: fixtureIds.org,
          version: 'atomic-fixture-only',
        },
      }),
    ).toBe(0);
  });
  it('serializes approval against requested changes so only one decision can commit', async () => {
    const { id } = await draft();
    await request(http())
      .post(`${base}/${id}/publish`)
      .set('x-fixture-actor', 'staff')
      .send({})
      .expect(201);
    const [approval, changes] = await Promise.all([
      request(http())
        .post(`${base}/${id}/approve`)
        .set('x-fixture-actor', 'owner')
        .send({}),
      request(http())
        .post(`${base}/${id}/request-changes`)
        .set('x-fixture-actor', 'owner')
        .send({ reason: 'Please change the materials' }),
    ]);
    expect([approval.status, changes.status].sort()).toEqual([201, 409]);
    const estimate = await fixture.prisma.estimates.findUniqueOrThrow({
      where: { id },
    });
    const open = await fixture.prisma.estimate_change_requests.count({
      where: { estimate_id: id, status: 'OPEN' },
    });
    expect(estimate.status).toBe(
      approval.status === 201 ? 'USER_APPROVED' : 'CHANGES_REQUESTED',
    );
    expect(open).toBe(approval.status === 201 ? 0 : 1);
  });
  it('serializes concurrent snapshots and rejects edits after publish', async () => {
    const { id, lineId } = await draft();
    await request(http())
      .post(`${base}/${id}/publish`)
      .set('x-fixture-actor', 'staff')
      .send({})
      .expect(201);
    await Promise.all(
      [1, 2].map(() =>
        request(http())
          .post(`${base}/${id}/versions`)
          .set('x-fixture-actor', 'staff')
          .send({})
          .expect(201),
      ),
    );
    expect(
      (
        await fixture.prisma.estimate_versions.findMany({
          where: { estimate_id: id },
          orderBy: { snapshot_version: 'asc' },
        })
      ).map((row) => row.snapshot_version),
    ).toEqual([1, 2, 3]);
    await request(http())
      .patch(`${base}/${id}/items/${lineId}`)
      .set('x-fixture-actor', 'staff')
      .send({ quantity: 9, overrideReason: 'A late edit should be rejected' })
      .expect(409);
    expect(
      (
        await fixture.prisma.boq_lines.findUniqueOrThrow({
          where: { id: lineId },
        })
      ).quantity,
    ).toBe(2);
    await request(http())
      .post(`${base}/${id}/approve`)
      .set('x-fixture-actor', 'other')
      .send({})
      .expect(403);
  });
});
