import { BadRequestException, ConflictException } from '@nestjs/common';
import { ContractorsService } from './contractors.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { EffectiveAccessResolver } from '../../infrastructure/authorization/effective-access-resolver.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import type { contractor_roster } from '../../generated/prisma/client';
const user = {
  id: 'operator',
  organizationId: 'org',
  orgPermissions: [],
  orgRoles: [],
  isPlatformAdmin: false,
} as unknown as AuthenticatedUser;
const record = (): contractor_roster => ({
  id: 'contractor',
  organization_id: 'org',
  request_key: 'request',
  input_hash: 'hash',
  name: 'Fixture contractor',
  trade: 'Masonry',
  city: 'Fixture city',
  contact_details: 'private-contact',
  notes: 'private-notes',
  availability: 'UNKNOWN',
  internal_review: 'REVIEWED',
  review_note: 'private-review',
  status: 'ACTIVE',
  revision: 1,
  created_by: 'operator',
  created_at: new Date(),
  updated_at: new Date(),
});
function setup(editor = false) {
  const roster = {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const plans = {
    findFirst: jest.fn(),
    findUnique: jest.fn().mockResolvedValue(null),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const tx = {
    contractor_roster: roster,
    contractor_plans: plans,
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  const prisma = {
    ...tx,
    $transaction: <T>(run: (client: typeof tx) => Promise<T>) => run(tx),
  } as unknown as PrismaService;
  const auditRecord = jest
    .fn<Promise<void>, [Parameters<AuditLogService['record']>[0], unknown?]>()
    .mockResolvedValue(undefined);
  const audit = { record: auditRecord } as unknown as AuditLogService;
  const access = {
    getAccessibleProject: jest
      .fn()
      .mockResolvedValue({ id: 'project', organization_id: 'org' }),
  } as unknown as ProjectAccessResolver;
  const permission = {
    hasProjectPermission: jest.fn().mockResolvedValue(editor),
  } as unknown as EffectiveAccessResolver;
  return {
    roster,
    plans,
    auditRecord,
    service: new ContractorsService(prisma, audit, access, permission),
  };
}
describe('contractor internal planning boundaries', () => {
  it('does not expose contacts or operator/private planning notes to project viewers', async () => {
    const { service, roster, plans } = setup();
    roster.findMany.mockResolvedValue([record()]);
    plans.findMany.mockResolvedValue([
      {
        id: 'plan',
        project_id: 'project',
        contractor_id: 'contractor',
        status: 'PLANNED',
        revision: 1,
        created_at: new Date(),
        cancelled_at: null,
        notes: 'private-plan',
        cancel_note: 'private-cancel',
      },
    ]);
    const page = await service.plans('project', user);
    const raw = JSON.stringify(page);
    for (const secret of [
      'private-contact',
      'private-notes',
      'private-review',
      'private-plan',
      'private-cancel',
    ])
      expect(raw).not.toContain(secret);
    expect(page.items[0].contractor.name).toBe('Fixture contractor');
    expect(page.items[0].status).toBe('PLANNED');
  });
  it('requires active, internally reviewed same-organization entries before creating a plan', async () => {
    const { service, roster, plans } = setup();
    roster.findFirst.mockResolvedValue({
      ...record(),
      internal_review: 'NOT_REVIEWED',
    });
    await expect(
      service.createPlan('project', user, {
        requestKey: 'request',
        contractorId: 'contractor',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(plans.create).not.toHaveBeenCalled();
    expect(roster.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'contractor', organization_id: 'org' },
      }),
    );
  });
  it('requires an explicit operator note for internal review and rejects stale revisions', async () => {
    const { service, roster } = setup();
    roster.findFirst.mockResolvedValue(record());
    await expect(
      service.update('contractor', user, {
        expectedRevision: 1,
        internalReview: 'REVIEWED',
        reviewNote: ' ',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.update('contractor', user, {
        expectedRevision: 0,
        status: 'INACTIVE',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(roster.update).not.toHaveBeenCalled();
  });
  it('withdraws an old internal review when identifying/contact details change', async () => {
    const { service, roster, auditRecord } = setup();
    roster.findFirst.mockResolvedValue(record());
    roster.update.mockResolvedValue({
      ...record(),
      name: 'Updated contractor',
      internal_review: 'NOT_REVIEWED',
      review_note: null,
      revision: 2,
    });
    await service.update('contractor', user, {
      expectedRevision: 1,
      name: 'Updated contractor',
    });
    const update = (roster.update.mock.calls as unknown[][])[0][0] as {
      data: Record<string, unknown>;
    };
    expect(update.data).toMatchObject({
      internal_review: 'NOT_REVIEWED',
      review_note: null,
      revision: { increment: 1 },
    });
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'contractor.roster.update',
        organizationId: 'org',
      }),
      expect.anything(),
    );
  });
  it('keeps internal record review distinct from credential verification in eligible options', async () => {
    const { service, roster } = setup();
    roster.findMany.mockResolvedValue([record()]);
    const options = await service.options('project', user);
    expect(options.items[0]).toMatchObject({
      internalReview: 'REVIEWED',
      availability: 'UNKNOWN',
    });
    expect(JSON.stringify(options)).not.toContain('private-contact');
    expect(JSON.stringify(options)).not.toContain('verified');
  });
});
