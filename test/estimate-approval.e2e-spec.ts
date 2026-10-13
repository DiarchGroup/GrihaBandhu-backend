import { randomUUID } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { MaterialsService } from '../src/modules/materials/materials.service';
import { EstimatesService } from '../src/modules/estimates/estimates.service';
import { BoqService } from '../src/modules/boq/boq.service';

// Exercises Phase 6 (approval, freeze, change requests, optional payment
// milestones) against the real database — real INSERT/SELECT, not mocks.
describe('Estimate approval Phase 6 (e2e, real database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let materialsService: MaterialsService;
  let estimatesService: EstimatesService;
  let boqService: BoqService;

  const SCOPE = { type: 'ALL' as const };
  const orgId = `org_smoke_${randomUUID()}`;
  const projectId = `project_smoke_${randomUUID()}`;
  let materialId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();

    prisma = app.get(PrismaService);
    materialsService = app.get(MaterialsService);
    estimatesService = app.get(EstimatesService);
    boqService = app.get(BoqService);

    await prisma.organizations.create({
      data: { id: orgId, name: 'Smoke Test Org (safe to delete)' },
    });
    await prisma.projects.create({
      data: {
        id: projectId,
        organization_id: orgId,
        customer_name: 'Smoke Test Customer',
        project_name: 'Smoke Test Project',
        location: 'Test City',
        progress_percent: 0,
        days_on_site: 0,
        days_remaining: 0,
        amount_paid_inr: 0,
        total_budget_inr: 0,
        last_updated_at: new Date().toISOString(),
        alert_text: '',
      },
    });
    const material = await materialsService.create(
      {
        name: 'Smoke Test Paint',
        category: 'paint',
        unit: 'litre',
        rateInr: 200,
      },
      orgId,
    );
    materialId = material.id;
  });

  afterAll(async () => {
    await prisma.estimate_change_requests.deleteMany({
      where: { project_id: projectId },
    });
    await prisma.estimate_versions.deleteMany({
      where: { project_id: projectId },
    });
    await prisma.boq_lines.deleteMany({ where: { project_id: projectId } });
    await prisma.estimates.deleteMany({ where: { project_id: projectId } });
    await prisma.payment_milestones.deleteMany({
      where: { project_id: projectId },
    });
    await prisma.projects.delete({ where: { id: projectId } });
    await prisma.organizations.delete({ where: { id: orgId } });
    await app.close();
  });

  it('approving freezes the estimate and its lines, and they appear in the main BOQ view', async () => {
    const estimate = await estimatesService.createDraft(projectId, SCOPE);
    await estimatesService.addItem(projectId, SCOPE, estimate.id, {
      materialId,
      quantity: 10,
    });

    const boqBefore = await boqService.getBoqForProject(projectId, SCOPE);
    expect(boqBefore.lines).toHaveLength(0); // still draft, not in the BOQ yet

    // Homeowner approval is only open on an estimate an admin has published.
    await expect(
      estimatesService.approve(projectId, SCOPE, estimate.id, {}),
    ).rejects.toBeInstanceOf(ConflictException);
    await estimatesService.publish(projectId, SCOPE, estimate.id);

    const result = await estimatesService.approve(
      projectId,
      SCOPE,
      estimate.id,
      {},
    );

    expect(result.status).toBe('USER_APPROVED');
    // Publishing snapshots v1; approval snapshots again.
    expect(result.version.snapshot_version).toBe(2);
    expect(result.paymentMilestone).toBeNull();

    const boqAfter = await boqService.getBoqForProject(projectId, SCOPE);
    expect(boqAfter.lines).toHaveLength(1);
    expect(boqAfter.subtotal).toBe(2000);
  });

  it('a frozen line can no longer be edited or removed through the direct BOQ endpoints', async () => {
    const boq = await boqService.getBoqForProject(projectId, SCOPE);
    const [frozenLine] = boq.lines;

    await expect(
      boqService.updateLineQuantity(projectId, SCOPE, frozenLine.id, {
        quantity: 99,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    await expect(
      boqService.removeLine(projectId, SCOPE, frozenLine.id),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('approving the same estimate twice is rejected', async () => {
    const [estimate] = await estimatesService.listForProject(projectId, SCOPE);

    await expect(
      estimatesService.approve(projectId, SCOPE, estimate.id, {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('a change request blocks approval until resolved', async () => {
    const draft = await estimatesService.createDraft(projectId, SCOPE);
    await estimatesService.addItem(projectId, SCOPE, draft.id, {
      materialId,
      quantity: 1,
    });
    await estimatesService.publish(projectId, SCOPE, draft.id);

    const changeRequest = await estimatesService.requestChanges(
      projectId,
      SCOPE,
      draft.id,
      { reason: 'Please use a different paint brand' },
    );
    expect(changeRequest.status).toBe('OPEN');

    await expect(
      estimatesService.approve(projectId, SCOPE, draft.id, {}),
    ).rejects.toBeInstanceOf(ConflictException);

    // A second OPEN request is not allowed while one is already open.
    await expect(
      estimatesService.requestChanges(projectId, SCOPE, draft.id, {
        reason: 'Also reconsider the quantity',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    await estimatesService.resolveChangeRequest(
      projectId,
      SCOPE,
      draft.id,
      changeRequest.id,
      { resolutionNote: 'Switched brands as requested' },
    );
    // A change request sends the estimate back to the admin, who republishes.
    await estimatesService.publish(projectId, SCOPE, draft.id);

    const approved = await estimatesService.approve(
      projectId,
      SCOPE,
      draft.id,
      {},
    );
    expect(approved.status).toBe('USER_APPROVED');
  });

  it('optionally creates a payment milestone for the grand total on approval', async () => {
    const draft = await estimatesService.createDraft(projectId, SCOPE);
    const withItem = await estimatesService.addItem(
      projectId,
      SCOPE,
      draft.id,
      { materialId, quantity: 5 },
    );
    await estimatesService.publish(projectId, SCOPE, draft.id);

    const result = await estimatesService.approve(projectId, SCOPE, draft.id, {
      createPaymentMilestones: true,
    });

    expect(result.paymentMilestone).not.toBeNull();
    expect(result.paymentMilestone!.amount_inr).toBe(withItem.grandTotal);
    expect(result.paymentMilestone!.status).toBe('Locked');
  });
});
