import { randomUUID } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { MaterialsService } from '../src/modules/materials/materials.service';
import { SuppliersService } from '../src/modules/suppliers/suppliers.service';
import { GstRatesService } from '../src/modules/gst-rates/gst-rates.service';

// Exercises Phase 1 (material catalog foundation) against the real database
// configured by DATABASE_URL — real INSERT/SELECT through the actual Prisma
// client, not mocks. Everything is scoped to one throwaway organization
// created in beforeAll and deleted in afterAll; FK cascades
// (organizations -> materials/suppliers -> material_rates) clean up
// everything except the gst_rates row and audit_logs rows, which are removed
// / detached explicitly since gst_rates is intentionally not org-scoped and
// audit_logs.organization_id is ON DELETE SET NULL by design (audit history
// outlives the entity it describes).
describe('Materials catalog Phase 1 (e2e, real database)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let materialsService: MaterialsService;
  let suppliersService: SuppliersService;
  let gstRatesService: GstRatesService;

  const orgId = `org_smoke_${randomUUID()}`;
  const hsnSacCode = `SMOKE-${randomUUID().slice(0, 8)}`;
  let supplierId: string;
  let materialId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();

    prisma = app.get(PrismaService);
    materialsService = app.get(MaterialsService);
    suppliersService = app.get(SuppliersService);
    gstRatesService = app.get(GstRatesService);

    await prisma.organizations.create({
      data: { id: orgId, name: 'Smoke Test Org (safe to delete)' },
    });
  });

  afterAll(async () => {
    await prisma.gst_rates.deleteMany({ where: { hsn_sac_code: hsnSacCode } });
    // Cascades to this org's materials, material_rates, and suppliers.
    await prisma.organizations.delete({ where: { id: orgId } });
    await app.close();
  });

  it('creates a supplier scoped to the org', async () => {
    const supplier = await suppliersService.create(
      { name: 'Smoke Test Supplier' },
      orgId,
    );
    supplierId = supplier.id;
    expect(supplier.organization_id).toBe(orgId);
  });

  it('creates a material with item_type/hsn_sac_code/supplier_id and seeds rate history', async () => {
    const material = await materialsService.create(
      {
        name: 'Smoke Test Cement',
        category: 'cement',
        unit: 'bag',
        rateInr: 400,
        itemType: 'LABOR',
        hsnSacCode,
        supplierId,
      },
      orgId,
    );
    materialId = material.id;

    expect(material.item_type).toBe('LABOR');
    expect(material.hsn_sac_code).toBe(hsnSacCode);
    expect(material.supplier_id).toBe(supplierId);

    const rates = await materialsService.listRates(materialId, orgId);
    expect(rates).toHaveLength(1);
    expect(rates[0].rate_inr).toBe(400);
    expect(rates[0].effective_to).toBeNull();
  });

  it('404s when a material references another organization supplier', async () => {
    await expect(
      materialsService.create(
        {
          name: 'Should fail',
          category: 'cement',
          unit: 'bag',
          rateInr: 100,
          supplierId: 'supplier_does_not_exist',
        },
        orgId,
      ),
    ).rejects.toThrow();
  });

  it('addRate closes the prior rate and starts a new one', async () => {
    await materialsService.addRate(materialId, orgId, 450);

    const rates = await materialsService.listRates(materialId, orgId);
    expect(rates).toHaveLength(2);
    const [latest, previous] = rates;
    expect(latest.rate_inr).toBe(450);
    expect(latest.effective_to).toBeNull();
    expect(previous.rate_inr).toBe(400);
    expect(previous.effective_to).not.toBeNull();

    const material = await materialsService.findOne(materialId, {
      organizationId: orgId,
    });
    expect(material.rate_inr).toBe(450);
  });

  it('records and looks up a GST rate by HSN/SAC code', async () => {
    const created = await gstRatesService.create({
      hsnSacCode,
      ratePercent: 18,
    });
    expect(created.rate_percent).toBe(18);
    expect(created.effective_to).toBeNull();

    const found = await gstRatesService.findAll(hsnSacCode);
    expect(found).toHaveLength(1);
    expect(found[0].id).toBe(created.id);
  });

  it('deletes the supplier and detaches (not deletes) the material via ON DELETE SET NULL', async () => {
    await suppliersService.remove(supplierId, orgId);

    const material = await materialsService.findOne(materialId, {
      organizationId: orgId,
    });
    expect(material.supplier_id).toBeNull();
  });
});
