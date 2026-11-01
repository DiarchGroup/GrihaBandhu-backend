import { NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { GstRatesService } from './gst-rates.service';

function serviceWith(prisma: Partial<Record<string, unknown>>) {
  const auditRecord = jest.fn();
  const audit = { record: auditRecord } as unknown as AuditLogService;
  const transaction = {
    ...prisma,
    gst_rates: {
      findFirst: jest.fn(),
      ...(prisma.gst_rates as Record<string, unknown>),
    },
    $queryRaw: jest.fn(),
  };
  const service = new GstRatesService(
    {
      ...prisma,
      $transaction: jest.fn((work: (tx: unknown) => unknown) =>
        work(transaction),
      ),
    } as unknown as PrismaService,
    audit,
  );
  return { service, auditRecord };
}

describe('GstRatesService', () => {
  it('is not organization-scoped: findAll filters only by hsnSacCode when given', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const { service } = serviceWith({ gst_rates: { findMany } });

    await service.findAll('2523');

    const [[findManyArgs]] = findMany.mock.calls as [
      [Prisma.gst_ratesFindManyArgs],
    ];
    expect(findManyArgs.where).toEqual({ hsn_sac_code: '2523' });
  });

  it('findAll returns every code when no filter is given', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const { service } = serviceWith({ gst_rates: { findMany } });

    await service.findAll();

    const [[findManyArgs]] = findMany.mock.calls as [
      [Prisma.gst_ratesFindManyArgs],
    ];
    expect(findManyArgs.where).toEqual({});
  });

  it('repeated current rate submissions do not create history or audit entries', async () => {
    const current = { id: 'current', rate_percent: 18 };
    const create = jest.fn();
    const updateMany = jest.fn();
    const { service, auditRecord } = serviceWith({
      gst_rates: {
        findFirst: jest.fn().mockResolvedValue(current),
        create,
        updateMany,
      },
    });
    expect(await service.create({ hsnSacCode: '2523', ratePercent: 18 })).toBe(
      current,
    );
    expect(create).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
    expect(auditRecord).not.toHaveBeenCalled();
  });

  it('404s when the id does not exist', async () => {
    const { service } = serviceWith({
      gst_rates: { findFirst: jest.fn().mockResolvedValue(null) },
    });

    await expect(service.findOne('gst_rate_missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('create closes the prior open-ended rate for the same HSN/SAC code before inserting the new one', async () => {
    const updateMany = jest.fn();
    const created = {
      id: 'gst_rate_1',
      hsn_sac_code: '2523',
      rate_percent: 28,
    };
    const create = jest.fn().mockResolvedValue(created);
    const { service, auditRecord } = serviceWith({
      gst_rates: { updateMany, create },
    });

    const result = await service.create(
      { hsnSacCode: '2523', ratePercent: 28 },
      'user_1',
    );

    const [[updateManyArgs]] = updateMany.mock.calls as [
      [Prisma.gst_ratesUpdateManyArgs],
    ];
    expect(updateManyArgs.where).toEqual({
      hsn_sac_code: '2523',
      effective_to: null,
    });

    const [[createArgs]] = create.mock.calls as [[Prisma.gst_ratesCreateArgs]];
    expect(createArgs.data.hsn_sac_code).toBe('2523');
    expect(createArgs.data.rate_percent).toBe(28);

    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'gst_rate.create',
        resourceId: 'gst_rate_1',
      }),
      expect.objectContaining({
        gst_rates: expect.objectContaining({ updateMany, create }) as unknown,
      }),
    );
    expect(result).toBe(created);
  });
});
