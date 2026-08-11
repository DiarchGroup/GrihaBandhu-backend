import { randomUUID } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { MaterialsService } from '../src/modules/materials/materials.service';
import { EstimatesService } from '../src/modules/estimates/estimates.service';
import { BoqService } from '../src/modules/boq/boq.service';

// Exercises Phase 2 (draft estimates + free-text custom items) against the
// real database — real INSERT/SELECT, not mocks. Also proves, end to end,
// that draft items stay out of the main BOQ view (BoqService.getBoqForProject
// filters to status: 'APPROVED') until an estimate is approved, which is not
// built yet (Phase 6).
describe('Estimates Phase 2 (e2e, real database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let materialsService: MaterialsService;
  let estimatesService: EstimatesService;
  let boqService: BoqService;

  const SCOPE = { type: 'ALL' as const };
  const orgId = `org_smoke_${randomUUID()}`;
  const projectId = `project_smoke_${randomUUID()}`;
  let materialId: string;
  let estimateId: string;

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
      { name: 'Smoke Test Steel', category: 'steel', unit: 'kg', rateInr: 90 },
      orgId,
    );
    materialId = material.id;
  });

  afterAll(async () => {
    // boq_lines/estimates -> projects is ON DELETE NO ACTION (matches every
    // other project-child table), so they must be cleared explicitly before
    // the project itself can be deleted.
    await prisma.boq_lines.deleteMany({ where: { project_id: projectId } });
    await prisma.estimates.deleteMany({ where: { project_id: projectId } });
    await prisma.projects.delete({ where: { id: projectId } });
    // Cascades to this org's materials/material_rates.
    await prisma.organizations.delete({ where: { id: orgId } });
    await app.close();
  });

  it('creates a draft estimate starting at version 1', async () => {
    const estimate = await estimatesService.createDraft(projectId, SCOPE);
    estimateId = estimate.id;
    expect(estimate.version).toBe(1);
    expect(estimate.status).toBe('DRAFT');
  });

  it('adds a catalog item, deriving price from the material', async () => {
    const result = await estimatesService.addItem(
      projectId,
      SCOPE,
      estimateId,
      {
        materialId,
        quantity: 10,
      },
    );

    expect(result.items).toHaveLength(1);
    expect(result.items[0].unit_rate_inr).toBe(90);
    expect(result.items[0].status).toBe('DRAFT');
  });

  it('adds a free-text custom item with a staff-supplied rate', async () => {
    const result = await estimatesService.addItem(
      projectId,
      SCOPE,
      estimateId,
      {
        customLabel: 'Site fencing',
        customCategory: 'sitework',
        customUnit: 'lot',
        customRateInr: 5000,
        quantity: 1,
      },
    );

    expect(result.items).toHaveLength(2);
    const custom = result.items.find((item) => item.label === 'Site fencing');
    expect(custom?.material_id).toBeNull();
    expect(custom?.unit_rate_inr).toBe(5000);
  });

  it('draft items do not appear in the main BOQ view yet', async () => {
    const boq = await boqService.getBoqForProject(projectId, SCOPE);
    expect(boq.lines).toHaveLength(0);
  });

  it('removes an item from the draft', async () => {
    const before = await estimatesService.findOne(projectId, SCOPE, estimateId);
    const [firstItem] = before.items;

    const after = await estimatesService.removeItem(
      projectId,
      SCOPE,
      estimateId,
      firstItem.id,
    );

    expect(after.items).toHaveLength(1);
    expect(
      after.items.find((item) => item.id === firstItem.id),
    ).toBeUndefined();
  });

  it('lists estimates for the project, newest version first', async () => {
    const second = await estimatesService.createDraft(projectId, SCOPE);
    const list = await estimatesService.listForProject(projectId, SCOPE);

    expect(list[0].id).toBe(second.id);
    expect(list[0].version).toBe(2);
  });
});
