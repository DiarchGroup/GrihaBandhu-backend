import { randomUUID } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { MaterialsService } from '../src/modules/materials/materials.service';
import { GstRatesService } from '../src/modules/gst-rates/gst-rates.service';
import { EstimatesService } from '../src/modules/estimates/estimates.service';
import { BoqService } from '../src/modules/boq/boq.service';

// Exercises Phase 4 (GST automation) against the real database: intra-state
// CGST+SGST split, inter-state IGST, and the flat-18% fallback for lines
// with no HSN/SAC configured — all resolved from real organizations.state /
// projects.site_state / gst_rates rows, not mocks.
describe('GST automation Phase 4 (e2e, real database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let materialsService: MaterialsService;
  let gstRatesService: GstRatesService;
  let estimatesService: EstimatesService;
  let boqService: BoqService;

  const SCOPE = { type: 'ALL' as const };
  const orgId = `org_smoke_${randomUUID()}`;
  const hsnSacCode = `SMOKE-${randomUUID().slice(0, 8)}`;
  let materialWithHsnId: string;
  let materialWithoutHsnId: string;

  async function makeProject(siteState: string | null) {
    const projectId = `project_smoke_${randomUUID()}`;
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
        site_state: siteState,
      },
    });
    return projectId;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();

    prisma = app.get(PrismaService);
    materialsService = app.get(MaterialsService);
    gstRatesService = app.get(GstRatesService);
    estimatesService = app.get(EstimatesService);
    boqService = app.get(BoqService);

    await prisma.organizations.create({
      data: {
        id: orgId,
        name: 'Smoke Test Org (safe to delete)',
        state: 'Maharashtra',
      },
    });

    await gstRatesService.create({ hsnSacCode, ratePercent: 28 });

    const withHsn = await materialsService.create(
      {
        name: 'Smoke Test Marble',
        category: 'marble',
        unit: 'sqft',
        rateInr: 100,
        hsnSacCode,
      },
      orgId,
    );
    materialWithHsnId = withHsn.id;

    const withoutHsn = await materialsService.create(
      { name: 'Smoke Test Sand', category: 'sand', unit: 'cft', rateInr: 100 },
      orgId,
    );
    materialWithoutHsnId = withoutHsn.id;
  });

  afterAll(async () => {
    await prisma.gst_rates.deleteMany({ where: { hsn_sac_code: hsnSacCode } });
    const projects = await prisma.projects.findMany({
      where: { organization_id: orgId },
      select: { id: true },
    });
    for (const project of projects) {
      await prisma.boq_lines.deleteMany({
        where: { project_id: project.id },
      });
      await prisma.estimates.deleteMany({
        where: { project_id: project.id },
      });
    }
    await prisma.projects.deleteMany({ where: { organization_id: orgId } });
    await prisma.organizations.delete({ where: { id: orgId } });
    await app.close();
  });

  it('splits into CGST+SGST when the project site state matches the organization state (intra-state)', async () => {
    const projectId = await makeProject('Maharashtra');

    const boq = await boqService.addLine(projectId, SCOPE, {
      materialId: materialWithHsnId,
      quantity: 10,
    });

    // subtotal = 10 * 100 = 1000; 28% of 1000 = 280 -> 140 + 140
    expect(boq.subtotal).toBe(1000);
    expect(boq.cgst).toBe(140);
    expect(boq.sgst).toBe(140);
    expect(boq.igst).toBe(0);
    expect(boq.gst).toBe(280);
    expect(boq.grandTotal).toBe(1280);
  });

  it('puts the full amount in IGST when the project site state differs from the organization state (inter-state)', async () => {
    const projectId = await makeProject('Karnataka');

    const boq = await boqService.addLine(projectId, SCOPE, {
      materialId: materialWithHsnId,
      quantity: 10,
    });

    expect(boq.subtotal).toBe(1000);
    expect(boq.cgst).toBe(0);
    expect(boq.sgst).toBe(0);
    expect(boq.igst).toBe(280);
    expect(boq.gst).toBe(280);
  });

  it('falls back to the flat 18% when the material has no HSN/SAC code configured', async () => {
    const projectId = await makeProject('Maharashtra');

    const boq = await boqService.addLine(projectId, SCOPE, {
      materialId: materialWithoutHsnId,
      quantity: 10,
    });

    // subtotal = 1000; fallback 18% = 180 -> 90 + 90
    expect(boq.gst).toBe(180);
    expect(boq.cgst).toBe(90);
    expect(boq.sgst).toBe(90);
  });

  it('defaults to intra-state when the project has no site_state configured yet', async () => {
    const projectId = await makeProject(null);

    const boq = await boqService.addLine(projectId, SCOPE, {
      materialId: materialWithHsnId,
      quantity: 10,
    });

    expect(boq.igst).toBe(0);
    expect(boq.cgst).toBe(140);
    expect(boq.sgst).toBe(140);
  });

  it('draft estimate totals also reflect GST automation, matching the approved BOQ path', async () => {
    const projectId = await makeProject('Karnataka');
    const estimate = await estimatesService.createDraft(projectId, SCOPE);

    const result = await estimatesService.addItem(
      projectId,
      SCOPE,
      estimate.id,
      {
        materialId: materialWithHsnId,
        quantity: 10,
      },
    );

    expect(result.subtotal).toBe(1000);
    expect(result.igst).toBe(280);
    expect(result.cgst).toBe(0);
    expect(result.gst).toBe(280);
  });
});
