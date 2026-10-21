import {
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ContactCrmSyncService } from './contact-crm-sync.service';
import { CrmDeliveryError } from '../../infrastructure/diarch360/diarch360.adapter';
import { ContactCrmDispatchState } from './contact-crm-dispatch-state';
import { ConfigService } from '@nestjs/config';

const admin = { id: 'admin', isPlatformAdmin: true } as never;
function fixture(status = 'pending') {
  const contact = {
    id: 'contact_1',
    consent_to_contact: true,
    crm_delivery: { status, crm_lead_id: 'a'.repeat(24), attempts: 0 },
  };
  const findUnique = jest.fn().mockResolvedValue(contact);
  const updateMany = jest.fn().mockResolvedValue({ count: 1 });
  const update = jest.fn().mockResolvedValue({});
  const create = jest.fn();
  const tx = {
    contact_crm_outbox: { updateMany, update },
    contact_events: { create },
  };
  const adapter = {
    assertConfigured: jest.fn(),
    send: jest.fn().mockResolvedValue({ leadId: 'a'.repeat(24) }),
  };
  const record = jest.fn();
  const service = new ContactCrmSyncService(
    {
      ...tx,
      contact_messages: { findUnique },
      $transaction: (cb: (value: unknown) => unknown) => cb(tx),
    } as never,
    adapter as never,
    { record } as never,
    new ContactCrmDispatchState(new ConfigService()),
  );
  return { service, adapter, updateMany, update, create, contact };
}
describe('durable CRM handoff', () => {
  it('denies non-platform callers before reading any enquiry', async () => {
    const f = fixture();
    await expect(f.service.dispatch('id')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(f.adapter.send).not.toHaveBeenCalled();
  });
  it('leaves pending data intact and sends nothing while disabled', async () => {
    const f = fixture();
    f.adapter.assertConfigured.mockImplementation(() => {
      throw new ServiceUnavailableException();
    });
    await expect(f.service.dispatch('id', admin)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(f.updateMany).not.toHaveBeenCalled();
    expect(f.adapter.send).not.toHaveBeenCalled();
  });
  it('prevents concurrent dispatch while another lease is held', async () => {
    const f = fixture();
    f.updateMany.mockResolvedValue({ count: 0 });
    await expect(f.service.dispatch('id', admin)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(f.adapter.send).not.toHaveBeenCalled();
  });
  it('persists an acknowledged CRM id and history only after the adapter succeeds', async () => {
    const f = fixture();
    expect(await f.service.dispatch('id', admin)).toEqual({
      status: 'synced',
      leadId: 'a'.repeat(24),
    });
    expect(f.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        contact_id: 'id',
        status: 'sending',
        lease_token: expect.any(String) as string,
      }) as unknown,
      data: expect.objectContaining({
        status: 'synced',
        crm_lead_id: 'a'.repeat(24),
      }) as unknown,
    });
    expect(f.create).toHaveBeenCalledTimes(2);
  });
  it('marks lost acknowledgements uncertain and never claims a successful sync', async () => {
    const f = fixture();
    f.adapter.send.mockRejectedValue(new CrmDeliveryError('uncertain'));
    await expect(f.service.dispatch('id', admin)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(f.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        contact_id: 'id',
        status: 'sending',
        lease_token: expect.any(String) as string,
      }) as unknown,
      data: expect.objectContaining({ status: 'uncertain' }) as unknown,
    });
    expect(f.create).toHaveBeenCalledTimes(2);
  });
  it('fences a stale successful worker after its lease is replaced', async () => {
    const f = fixture();
    f.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    await expect(f.service.dispatch('id', admin)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(f.create).toHaveBeenCalledTimes(1);
    const token = (
      f.updateMany.mock.calls[0] as unknown as [
        { data: { lease_token: string } },
      ]
    )[0].data.lease_token;
    expect(f.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { contact_id: 'id', status: 'sending', lease_token: token },
      }),
    );
  });
  it('does not redeliver a completed handoff', async () => {
    const f = fixture('synced');
    expect(await f.service.dispatch('id', admin)).toMatchObject({
      status: 'synced',
    });
    expect(f.adapter.send).not.toHaveBeenCalled();
  });
});
