import { ConflictException } from '@nestjs/common';
import { FranchiseService } from './franchise.service';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { AuditLogService } from '../../infrastructure/audit/audit-log.service';
describe('franchise capture receipt', () => {
  function setup() {
    let row: Record<string, unknown> | null = null;
    const create = jest.fn(({ data }: { data: Record<string, unknown> }) => {
      row = data;
      return Promise.resolve(data);
    });
    const client = {
      franchise_applications: {
        create,
        findUnique: jest.fn(() => Promise.resolve(row)),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    const prisma = {
      $transaction: (run: (tx: typeof client) => Promise<unknown>) =>
        run(client),
    };
    const record = jest.fn().mockResolvedValue(undefined);
    return {
      service: new FranchiseService(
        prisma as unknown as PrismaService,
        { record } as unknown as AuditLogService,
      ),
      create,
      record,
    };
  }
  const payload = {
    name: ' Synthetic   Applicant ',
    phone: '98765 43210',
    city: ' Patna ',
    idempotencyKey: 'cf19b0be-de47-4d7b-b89d-cb80507ef5a7',
  };
  it('normalizes input, returns only safe receipt, and repeated input creates one audited record', async () => {
    const { service, create, record } = setup();
    const first = await service.create(payload);
    const repeat = await service.create({
      ...payload,
      name: 'Synthetic Applicant',
      phone: '+919876543210',
    });
    expect(repeat).toEqual(first);
    expect(Object.keys(first).sort()).toEqual(['reference', 'status']);
    expect(create).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data).toMatchObject({
      name: 'Synthetic Applicant',
      phone: '+919876543210',
      city: 'Patna',
    });
  });
  it('does not reuse receipt for different application details', async () => {
    const { service } = setup();
    await service.create(payload);
    await expect(
      service.create({ ...payload, city: 'Delhi' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('rejects malformed phone before a persistence attempt', async () => {
    const { service, create } = setup();
    await expect(
      service.create({ ...payload, phone: '123<script>' }),
    ).rejects.toThrow('valid phone');
    expect(create).not.toHaveBeenCalled();
  });
});
