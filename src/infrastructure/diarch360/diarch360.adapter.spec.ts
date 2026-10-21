import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CrmDeliveryError, Diarch360Adapter } from './diarch360.adapter';

const contact = {
  id: 'contact_b1da333c-228a-4f09-b999-39ea6a23d773',
  name: 'Test Person',
  phone: '+919876543210',
  email: 'test@example.com',
  city: 'Pune',
  plot_size: '30 x 40 ft',
  help_type: 'Build a home',
  intent: 'construction',
  source: 'hero',
  timeframe: 'within-3-months',
  message: 'Isolated test enquiry',
  consent_to_contact: true,
} as never;
function adapter(overrides: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = {
    'diarch360.enabled': true,
    'diarch360.baseUrl': 'http://127.0.0.1:9999',
    'diarch360.token': 'test-only-no-live-credential-'.repeat(2),
    ...overrides,
  };
  return new Diarch360Adapter({
    get: (key: string) => values[key],
  } as ConfigService);
}
describe('Diarch360 one-way adapter contract', () => {
  const fetchMock = jest.fn();
  const originalFetch = global.fetch;
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });
  afterAll(() => {
    global.fetch = originalFetch;
  });
  it('sends the exact allowlisted contract with the stable capture reference and refuses redirects', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          leadId: 'a'.repeat(24),
          externalInquiryId: 'contact_b1da333c-228a-4f09-b999-39ea6a23d773',
          replayed: false,
        }),
        { status: 201 },
      ),
    );
    expect(await adapter().send(contact)).toEqual({ leadId: 'a'.repeat(24) });
    const args = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(args[0]).toBe(
      'http://127.0.0.1:9999/api/internal/grihabandhu/leads',
    );
    expect(args[1].redirect).toBe('error');
    const payload: unknown = JSON.parse(args[1].body as string);
    expect(payload).toEqual({
      externalInquiryId: 'contact_b1da333c-228a-4f09-b999-39ea6a23d773',
      name: 'Test Person',
      phone: '+919876543210',
      email: 'test@example.com',
      city: 'Pune',
      plotSize: '30 x 40 ft',
      helpType: 'Build a home',
      intent: 'construction',
      source: 'hero',
      timeframe: 'within-3-months',
      message: 'Isolated test enquiry',
      consentToContact: true,
    });
  });
  it.each([
    { 'diarch360.enabled': false },
    { 'diarch360.token': '' },
    { 'diarch360.baseUrl': 'http://non-local.example' },
    { 'diarch360.baseUrl': 'https://example.com?token=bad' },
  ])(
    'makes no request with disabled or unsafe configuration %j',
    async (config) => {
      await expect(adapter(config).send(contact)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
  it('treats lost responses and malformed acknowledgements as uncertain', async () => {
    fetchMock.mockRejectedValueOnce(new Error('timeout'));
    await expect(adapter().send(contact)).rejects.toMatchObject({
      code: 'uncertain',
    });
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          leadId: 'a'.repeat(24),
          externalInquiryId: 'foreign',
        }),
      ),
    );
    await expect(adapter().send(contact)).rejects.toBeInstanceOf(
      CrmDeliveryError,
    );
  });
  it.each([
    [409, 'conflict'],
    [401, 'rejected'],
    [503, 'uncertain'],
    [429, 'uncertain'],
  ])(
    'classifies HTTP %s without exposing provider bodies',
    async (status, code) => {
      fetchMock.mockResolvedValue(
        new Response('private upstream response', { status }),
      );
      await expect(adapter().send(contact)).rejects.toMatchObject({ code });
    },
  );
});
