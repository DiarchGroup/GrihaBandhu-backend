import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { PaymentsService } from './payments.service';
import { PaymentMethod } from './dto/create-payment-intent.dto';

const SCOPE = { type: 'ALL' as const };
const PROJECT = {
  id: 'project_1',
  organization_id: 'org_1',
  project_name: 'Villa',
};

describe('PaymentsService milestone management', () => {
  const audit = { record: jest.fn() } as unknown as AuditLogService;
  const accessResolver = {
    getAccessibleProject: jest.fn().mockResolvedValue(PROJECT),
  } as unknown as ProjectAccessResolver;

  function serviceWith(prisma: Partial<Record<string, unknown>>) {
    prisma.$transaction ??= (run: (tx: unknown) => Promise<unknown>) =>
      run(prisma);
    return new PaymentsService(
      prisma as unknown as PrismaService,
      accessResolver,
      audit,
    );
  }

  it('defaults a new milestone to Locked and the next sort position', async () => {
    const create = jest.fn((args: Prisma.payment_milestonesCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const service = serviceWith({
      payment_milestones: {
        aggregate: jest.fn().mockResolvedValue({ _max: { sort_order: 2 } }),
        create,
      },
    });

    const result = await service.createMilestone('project_1', SCOPE, {
      label: 'Foundation',
      dateLabel: 'On completion',
      amountInr: 100000,
    });

    const [[createArgs]] = create.mock.calls;
    expect(createArgs.data.status).toBe('Locked');
    expect(createArgs.data.sort_order).toBe(3);
    expect(createArgs.data.certification_note).toBe('');
    expect(result.status).toBe('Locked');
  });

  it('404s updating a milestone that does not belong to the project', async () => {
    const service = serviceWith({
      payment_milestones: { findFirst: jest.fn().mockResolvedValue(null) },
    });

    await expect(
      service.updateMilestone('project_1', SCOPE, 'pm_missing', {}),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects changing amount on an already-Paid milestone', async () => {
    const update = jest.fn();
    const service = serviceWith({
      payment_milestones: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'pm_1', status: 'Paid', amount_inr: 100 }),
        update,
      },
    });

    await expect(
      service.updateMilestone('project_1', SCOPE, 'pm_1', {
        amountInr: 999,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });

  it('rejects changing status away from Paid via the update endpoint', async () => {
    const update = jest.fn();
    const service = serviceWith({
      payment_milestones: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'pm_1', status: 'Paid', amount_inr: 100 }),
        update,
      },
    });

    await expect(
      service.updateMilestone('project_1', SCOPE, 'pm_1', {
        status: 'Due',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });

  it('still allows cosmetic edits on an already-Paid milestone', async () => {
    const updated = { id: 'pm_1', status: 'Paid', label: 'Updated label' };
    const service = serviceWith({
      payment_milestones: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'pm_1', status: 'Paid', amount_inr: 100 }),
        update: jest.fn().mockResolvedValue(updated),
      },
    });

    await expect(
      service.updateMilestone('project_1', SCOPE, 'pm_1', {
        label: 'Updated label',
      }),
    ).resolves.toBe(updated);
  });
});

describe('PaymentsService.createIntent milestone guard', () => {
  const audit = { record: jest.fn() } as unknown as AuditLogService;
  const accessResolver = {
    getAccessibleProject: jest.fn().mockResolvedValue(PROJECT),
  } as unknown as ProjectAccessResolver;

  function serviceWith(prisma: Partial<Record<string, unknown>>) {
    return new PaymentsService(
      prisma as unknown as PrismaService,
      accessResolver,
      audit,
    );
  }

  it.each(['Locked', 'Paid'])(
    'rejects creating an intent against a %s milestone',
    async (status) => {
      const service = serviceWith({
        payment_milestones: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ id: 'pm_1', status, amount_inr: 100 }),
        },
      });

      await expect(
        service.createIntent('project_1', SCOPE, {
          method: PaymentMethod.CASH,
          milestoneId: 'pm_1',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it('creates an intent against a Due milestone', async () => {
    const create = jest.fn((args: Prisma.payment_intentsCreateArgs) =>
      Promise.resolve({ ...args.data }),
    );
    const service = serviceWith({
      payment_milestones: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'pm_1', status: 'Due', amount_inr: 100 }),
      },
      payment_intents: { create },
    });

    const intent = await service.createIntent('project_1', SCOPE, {
      method: PaymentMethod.CASH,
      milestoneId: 'pm_1',
    });

    expect(intent.status).toBe('Pending');
  });
});

describe('PaymentsService.confirmIntent settlement', () => {
  const auditRecord = jest.fn();
  const audit = { record: auditRecord } as unknown as AuditLogService;
  const accessResolver = {
    getAccessibleProject: jest.fn().mockResolvedValue(PROJECT),
  } as unknown as ProjectAccessResolver;

  const PENDING_INTENT = {
    id: 'intent_1',
    project_id: 'project_1',
    payment_milestone_id: 'pm_1',
    amount_inr: 500,
    status: 'Pending',
  };

  function txMock() {
    return {
      payment_intents: {
        updateMany: jest.fn((_args: Prisma.payment_intentsUpdateManyArgs) =>
          Promise.resolve({ count: 1 }),
        ),
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ ...PENDING_INTENT, status: 'Confirmed' }),
      },
      payment_milestones: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findFirstOrThrow: jest.fn().mockResolvedValue({
          id: 'pm_1',
          status: 'Paid',
          label: 'Foundation',
        }),
        update: jest.fn().mockResolvedValue({
          id: 'pm_1',
          status: 'Paid',
          label: 'Foundation',
        }),
      },
      receipts: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn((args: Prisma.receiptsCreateArgs) =>
          Promise.resolve(args.data),
        ),
      },
      projects: {
        updateMany: jest.fn((_args: Prisma.projectsUpdateManyArgs) =>
          Promise.resolve({ count: 1 }),
        ),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          ...PROJECT,
          amount_paid_inr: 0,
          total_budget_inr: 1000,
        }),
        update: jest.fn((_args: Prisma.projectsUpdateArgs) =>
          Promise.resolve(PROJECT),
        ),
      },
    };
  }

  function serviceWith(
    tx: ReturnType<typeof txMock>,
    intentLookup: unknown = PENDING_INTENT,
  ) {
    const prisma = {
      payment_intents: {
        findFirst: jest.fn().mockResolvedValue(intentLookup),
      },
      $transaction: jest.fn((cb: (tx: unknown) => unknown) => cb(tx)),
    };
    return new PaymentsService(
      prisma as unknown as PrismaService,
      accessResolver,
      audit,
    );
  }

  it('404s confirming an intent that does not belong to the project', async () => {
    const service = serviceWith(txMock(), null);

    await expect(
      service.confirmIntent('project_1', 'intent_missing', SCOPE),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects confirming an intent that is no longer Pending (race guard)', async () => {
    const tx = txMock();
    tx.payment_intents.updateMany.mockResolvedValue({ count: 0 });
    const service = serviceWith(tx);

    await expect(
      service.confirmIntent('project_1', 'intent_1', SCOPE),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.payment_milestones.update).not.toHaveBeenCalled();
    expect(tx.projects.update).not.toHaveBeenCalled();
  });

  it('rejects a second intent for an already settled milestone', async () => {
    const tx = txMock();
    const milestoneClaim = jest.fn().mockResolvedValue({ count: 0 });
    Object.assign(tx.payment_milestones, { updateMany: milestoneClaim });
    Object.assign(tx.projects, {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    });
    const service = serviceWith(tx);
    await expect(
      service.confirmIntent('project_1', 'intent_2', SCOPE),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.receipts.create).not.toHaveBeenCalled();
  });

  it('atomically settles intent, milestone, receipt, and project budget', async () => {
    const tx = txMock();
    const service = serviceWith(tx);

    const result = await service.confirmIntent(
      'project_1',
      'intent_1',
      SCOPE,
      'user_1',
    );

    const [[updateManyArgs]] = tx.payment_intents.updateMany.mock.calls;
    expect(updateManyArgs.where).toEqual({
      id: 'intent_1',
      project_id: 'project_1',
      status: 'Pending',
    });
    expect(updateManyArgs.data.status).toBe('Confirmed');
    expect(typeof updateManyArgs.data.confirmed_at).toBe('string');

    expect(tx.payment_milestones.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'pm_1',
          project_id: 'project_1',
          status: 'Due',
          amount_inr: 500,
        },
        data: { status: 'Paid' },
      }),
    );

    const [[projectsUpdateArgs]] = tx.projects.updateMany.mock.calls;
    expect(projectsUpdateArgs.where).toEqual({
      id: 'project_1',
      total_budget_inr: 1000,
      amount_paid_inr: { lte: 500 },
    });
    expect(projectsUpdateArgs.data.amount_paid_inr).toEqual({
      increment: 500,
    });
    expect(tx.receipts.create).toHaveBeenCalled();
    expect(result.receipt.receipt_number).toBe('RCPT-0001');
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'payment_intent.confirm' }),
    );
  });

  it('rejects a concurrently changed budget before creating a receipt', async () => {
    const tx = txMock();
    tx.projects.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      serviceWith(tx).confirmIntent('project_1', 'intent_1', SCOPE),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.receipts.create).not.toHaveBeenCalled();
  });

  it('rejects settlement that would push amount paid over the total budget', async () => {
    const tx = txMock();
    tx.projects.findUniqueOrThrow.mockResolvedValue({
      ...PROJECT,
      amount_paid_inr: 700,
      total_budget_inr: 1000,
    });
    const service = serviceWith(tx);

    await expect(
      service.confirmIntent('project_1', 'intent_1', SCOPE),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.payment_milestones.update).not.toHaveBeenCalled();
    expect(tx.projects.update).not.toHaveBeenCalled();
  });
});
