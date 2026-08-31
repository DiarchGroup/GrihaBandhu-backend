import { InternalServerErrorException, Logger } from '@nestjs/common';
import { StubOtpProvider } from './stub-otp.provider';

function buildProvider(nodeEnv = 'development'): StubOtpProvider {
  const config = { get: jest.fn(() => nodeEnv) };
  return new StubOtpProvider(config as never);
}

async function sendAndReadLoggedCode(
  provider: StubOtpProvider,
  phone = '+919876543210',
): Promise<{ verificationId: string; code: string }> {
  const warnSpy = jest.spyOn(Logger.prototype, 'warn');
  const { verificationId } = await provider.send(phone);
  const logged = warnSpy.mock.calls
    .map((call) => String(call[0]))
    .find((message) => message.includes(verificationId));
  const code = logged?.match(/OTP for .*?: (\d{6})/)?.[1];
  if (!code) {
    throw new Error('StubOtpProvider did not log a 6-digit code');
  }
  return { verificationId, code };
}

describe('StubOtpProvider', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('sends a 6-digit code (logged) and verifies it successfully', async () => {
    const provider = buildProvider();
    const { verificationId, code } = await sendAndReadLoggedCode(provider);

    expect(verificationId).toMatch(/^otpstub_/);
    await expect(provider.verify(verificationId, code)).resolves.toBe(true);
  });

  it('rejects a wrong code without consuming the pending entry', async () => {
    const provider = buildProvider();
    const { verificationId, code } = await sendAndReadLoggedCode(provider);

    await expect(provider.verify(verificationId, '000000')).resolves.toBe(
      false,
    );
    // The wrong guess above must not have burned the OTP — the real code
    // still works.
    await expect(provider.verify(verificationId, code)).resolves.toBe(true);
  });

  it('is single-use — verifying the same code twice fails the second time', async () => {
    const provider = buildProvider();
    const { verificationId, code } = await sendAndReadLoggedCode(provider);

    await expect(provider.verify(verificationId, code)).resolves.toBe(true);
    await expect(provider.verify(verificationId, code)).resolves.toBe(false);
  });

  it('rejects an unknown verificationId', async () => {
    const provider = buildProvider();
    await expect(provider.verify('does-not-exist', '123456')).resolves.toBe(
      false,
    );
  });

  it('rejects an expired code', async () => {
    const provider = buildProvider();
    const { verificationId, code } = await sendAndReadLoggedCode(provider);

    jest.useFakeTimers({ doNotFake: ['nextTick'] });
    jest.setSystemTime(Date.now() + 11 * 60 * 1000);

    await expect(provider.verify(verificationId, code)).resolves.toBe(false);
  });

  it('refuses to run in production rather than silently pretending to work', async () => {
    const provider = buildProvider('production');

    await expect(provider.send('+919876543210')).rejects.toThrow(
      InternalServerErrorException,
    );
    await expect(provider.verify('any', '123456')).rejects.toThrow(
      InternalServerErrorException,
    );
  });
});
