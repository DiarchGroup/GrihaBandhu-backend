import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { ContactService } from './contact.service';

const dto = {
  name: '  Test   Person ',
  phone: '(98765) 43210',
  email: 'TEST@example.com',
  helpType: 'Build a home',
  source: 'hero',
  intent: 'construction',
  consentToContact: true,
  idempotencyKey: 'b1da333c-228a-4f09-b999-39ea6a23d773',
};
function fixture() {
  let row: Record<string, unknown> | null = null;
  const findUnique = jest.fn(() => Promise.resolve(row));
  const create = jest.fn(({ data }: { data: Record<string, unknown> }) => {
    row = data;
    return Promise.resolve(data);
  });
  const findMany = jest.fn().mockResolvedValue([]);
  const record = jest.fn();
  const service = new ContactService(
    { contact_messages: { findUnique, create, findMany } } as never,
    { record } as never,
  );
  return { service, create, findUnique, findMany, record };
}
describe('ContactService capture and access', () => {
  it('normalizes contact, atomically enqueues and returns a reference without private fields', async () => {
    const f = fixture();
    const receipt = await f.service.create(dto);
    expect(receipt).toEqual({
      reference: expect.stringMatching(/^contact_/) as string,
      status: 'received',
    });
    expect(f.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: 'Test Person',
        phone: '+919876543210',
        email: 'test@example.com',
        source: 'hero',
        intent: 'construction',
        consent_to_contact: true,
        crm_delivery: {
          create: expect.objectContaining({ status: 'pending' }) as unknown,
        },
      }) as unknown,
    });
    expect(f.record).toHaveBeenCalledTimes(1);
  });
  it('returns the same reference on retries and rejects key reuse with changed data', async () => {
    const f = fixture();
    const first = await f.service.create(dto);
    expect(await f.service.create(dto)).toEqual(first);
    expect(f.create).toHaveBeenCalledTimes(1);
    await expect(
      f.service.create({ ...dto, phone: '+14155550101' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(f.create).toHaveBeenCalledTimes(1);
  });
  it('resolves a simultaneous capture unique-key race to the same reference', async () => {
    const f = fixture();
    const first = await f.service.create(dto);
    f.findUnique.mockResolvedValueOnce(null);
    f.create.mockRejectedValueOnce({ code: 'P2002' });
    expect(await f.service.create(dto)).toEqual(first);
  });
  it.each(['bad-phone', '123', '00000000', '123456789012345678'])(
    'rejects invalid phone %s before persistence',
    async (phone) => {
      const f = fixture();
      await expect(f.service.create({ ...dto, phone })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(f.create).not.toHaveBeenCalled();
    },
  );
  it('captures legacy clients without claiming permission to transfer them', async () => {
    const f = fixture();
    await f.service.create({ ...dto, consentToContact: undefined });
    expect(f.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        consent_to_contact: false,
        crm_delivery: {
          create: expect.objectContaining({
            status: 'blocked_consent',
          }) as unknown,
        },
      }) as unknown,
    });
  });
  it('denies tenant admins and missing identities before listing or history reads', async () => {
    const f = fixture();
    await expect(f.service.findAll()).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      f.service.history('foreign', {
        id: 'tenant-admin',
        isPlatformAdmin: false,
      } as never),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(f.findMany).not.toHaveBeenCalled();
    expect(f.findUnique).not.toHaveBeenCalled();
  });
});
