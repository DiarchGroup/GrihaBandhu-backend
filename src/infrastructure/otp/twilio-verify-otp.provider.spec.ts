jest.mock('twilio', () => ({ __esModule: true, default: jest.fn() }));

import { ConfigService } from '@nestjs/config';
import twilio from 'twilio';
import { TwilioVerifyOtpProvider } from './twilio-verify-otp.provider';

describe('TwilioVerifyOtpProvider', () => {
  const createVerification = jest.fn();
  const createCheck = jest.fn();
  const services = jest.fn(() => ({
    verifications: { create: createVerification },
    verificationChecks: { create: createCheck },
  }));
  const twilioMock = twilio as unknown as jest.Mock;
  const config = {
    getOrThrow: jest.fn(
      (key: string) =>
        ({
          TWILIO_ACCOUNT_SID: 'ACaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          TWILIO_AUTH_TOKEN: 'token',
          TWILIO_VERIFY_SERVICE_SID: 'VAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        })[key],
    ),
  } as unknown as ConfigService;

  beforeEach(() => {
    jest.clearAllMocks();
    twilioMock.mockReturnValue({ verify: { v2: { services } } });
  });

  it('sends an SMS verification and checks the supplied phone number', async () => {
    createVerification.mockResolvedValue({ sid: 'VE123' });
    createCheck.mockResolvedValue({ status: 'approved' });
    const provider = new TwilioVerifyOtpProvider(config);

    await expect(provider.send('+919876543210')).resolves.toEqual({
      verificationId: 'VE123',
    });
    await expect(provider.verify('+919876543210', '123456')).resolves.toBe(
      true,
    );

    expect(createVerification).toHaveBeenCalledWith({
      to: '+919876543210',
      channel: 'sms',
    });
    expect(createCheck).toHaveBeenCalledWith({
      to: '+919876543210',
      code: '123456',
    });
  });
});
