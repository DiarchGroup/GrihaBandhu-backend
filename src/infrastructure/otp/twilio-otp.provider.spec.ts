import { TwilioOtpProvider } from './twilio-otp.provider';

function buildProvider(configOverrides: Record<string, string> = {}) {
  const values: Record<string, string> = {
    'twilio.verifyServiceSid': 'VA123',
    ...configOverrides,
  };
  const config = { get: jest.fn((key: string) => values[key]) };
  const createVerification = jest.fn(() =>
    Promise.resolve({ sid: 'VE123', status: 'pending' }),
  );
  const createVerificationCheck = jest.fn(() =>
    Promise.resolve({ valid: true }),
  );
  const services = jest.fn(() => ({
    verifications: { create: createVerification },
    verificationChecks: { create: createVerificationCheck },
  }));
  const client = { verify: { v2: { services } } };
  const provider = new TwilioOtpProvider(config as never, client as never);

  return { provider, services, createVerification, createVerificationCheck };
}

describe('TwilioOtpProvider.send', () => {
  it('creates a Twilio Verify verification for the phone number', async () => {
    const { provider, services, createVerification } = buildProvider();

    const result = await provider.send('+919876543210');

    expect(services).toHaveBeenCalledWith('VA123');
    expect(createVerification).toHaveBeenCalledWith({
      to: '+919876543210',
      channel: 'sms',
    });
    expect(result.verificationId).toBe('VE123');
  });

  it('propagates Twilio API errors during send', async () => {
    const config = { get: jest.fn(() => 'VA123') };
    const createVerification = jest.fn(() => Promise.reject(new Error('boom')));
    const client = {
      verify: {
        v2: {
          services: jest.fn(() => ({
            verifications: { create: createVerification },
            verificationChecks: { create: jest.fn() },
          })),
        },
      },
    };
    const provider = new TwilioOtpProvider(config as never, client as never);

    await expect(provider.send('+919876543210')).rejects.toThrow('boom');
  });
});

describe('TwilioOtpProvider.verify', () => {
  it('checks the submitted code against the Twilio verification sid', async () => {
    const { provider, services, createVerificationCheck } = buildProvider();

    await provider.send('+919876543210');
    const valid = await provider.verify('VE123', '123456');

    expect(services).toHaveBeenCalledWith('VA123');
    expect(createVerificationCheck).toHaveBeenCalledWith({
      verificationSid: 'VE123',
      code: '123456',
    });
    expect(valid).toBe(true);
  });

  it('returns false when Twilio declines the verification code', async () => {
    const { provider, createVerificationCheck } = buildProvider();
    createVerificationCheck.mockResolvedValue({ valid: false });

    await expect(provider.verify('VE123', '000000')).resolves.toBe(false);
  });

  it('returns false when the Twilio verification API errors', async () => {
    const config = { get: jest.fn(() => 'VA123') };
    const createVerificationCheck = jest.fn(() =>
      Promise.reject(new Error('boom')),
    );
    const client = {
      verify: {
        v2: {
          services: jest.fn(() => ({
            verifications: { create: jest.fn() },
            verificationChecks: { create: createVerificationCheck },
          })),
        },
      },
    };
    const provider = new TwilioOtpProvider(config as never, client as never);

    await expect(provider.verify('VE123', '123456')).resolves.toBe(false);
  });
});
