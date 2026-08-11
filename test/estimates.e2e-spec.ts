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
    // boq_lines/estimates/estimate_versions -> projects are all ON DELETE
    // NO ACTION (matches every other project-child table), so they must be
    // cleared explicitly, in FK-dependency order, before the project itself
    // can be deleted: estimate_versions references estimates, so it goes
    // first.
    await prisma.estimate_versions.deleteMany({
      where: { project_id: projectId },
    });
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
    expect(result.items[0].taxable_amount_inr).toBe(900); // 10 * 90, 0% wastage/margin/discount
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

  it('applies wastage/margin/discount end to end through the direct BOQ add-line path, and the totals reflect it', async () => {
    // 10 units * 1.10 (10% wastage) = 11 effective units * 90 = 990 base;
    // +10% margin = 1089; -10% discount of 1089 = 108.9 -> 980.1, rounds to 980.
    const boq = await boqService.addLine(projectId, SCOPE, {
      materialId,
      quantity: 10,
      wastagePercent: 10,
      marginPercent: 10,
      discountPercent: 10,
    });

    const line = boq.lines.find((l) => l.wastage_percent === 10);
    expect(line).toBeDefined();
    expect(line!.taxable_amount_inr).toBe(980);
    expect(line!.calculation_version).toBe(1);
    expect(line!.rate_snapshot_json).toBeTruthy();
    // subtotal is recomputed live from columns, not read from the stored
    // snapshot — this confirms both paths agree.
    expect(boq.subtotal).toBe(980);
    expect(boq.gst).toBe(Math.round(980 * 0.18));
  });

  it('creates version 1 as an immutable snapshot matching current totals', async () => {
    // At this point estimateId (from the earlier "removes an item" test) has
    // exactly one item left: the custom "Site fencing" item, rate 5000.
    const version = await estimatesService.createVersion(
      projectId,
      SCOPE,
      estimateId,
    );

    expect(version.snapshot_version).toBe(1);
    expect(version.subtotal_inr).toBe(5000);
    expect(version.gst_inr).toBe(Math.round(5000 * 0.18));
    expect((version.items_snapshot_json as { label: string }[])[0].label).toBe(
      'Site fencing',
    );
  });

  it('creates version 2 after adding another item, and compareVersions reports it as added', async () => {
    await estimatesService.addItem(projectId, SCOPE, estimateId, {
      materialId,
      quantity: 5,
    });
    const version2 = await estimatesService.createVersion(
      projectId,
      SCOPE,
      estimateId,
    );
    expect(version2.snapshot_version).toBe(2);

    const versions = await estimatesService.listVersions(
      projectId,
      SCOPE,
      estimateId,
    );
    expect(versions).toHaveLength(2);
    expect(versions[0].snapshot_version).toBe(2); // newest first

    const diff = await estimatesService.compareVersions(
      projectId,
      SCOPE,
      estimateId,
      1,
      2,
    );

    expect(diff.itemsAdded).toHaveLength(1);
    expect((diff.itemsAdded[0] as unknown as { label: string }).label).toBe(
      'Smoke Test Steel',
    );
    expect(diff.itemsRemoved).toHaveLength(0);
    expect(diff.itemsChanged).toHaveLength(0);
    expect(diff.versionB.grand_total_inr).toBeGreaterThan(
      diff.versionA.grand_total_inr,
    );
  });
});
