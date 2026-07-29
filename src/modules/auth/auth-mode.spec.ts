import {
  encodeAuthModeState,
  extractAuthModeFromState,
  normalizeAuthMode,
  resolveFrontendUrl,
  resolveWorkosRedirectUri,
} from './auth-mode';

describe('auth mode helpers', () => {
  it('uses development redirect uri and localhost frontend when requested', () => {
    const mode = normalizeAuthMode('development');

    expect(mode).toBe('development');
    expect(
      resolveWorkosRedirectUri(
        mode,
        'https://www.grihabandhu.com/callback',
      ),
    ).toBe('http://localhost:3001/callback');
    expect(
      resolveFrontendUrl(
        ['https://www.grihabandhu.com', 'http://localhost:3001'],
        mode,
      ),
    ).toBe('http://localhost:3001');
  });

  it('uses the production redirect uri when mode is production or omitted', () => {
    expect(normalizeAuthMode('production')).toBe('production');
    expect(normalizeAuthMode(undefined)).toBe('production');
    expect(
      resolveWorkosRedirectUri(
        'production',
        'https://www.grihabandhu.com/callback',
      ),
    ).toBe('https://www.grihabandhu.com/callback');
    expect(
      resolveFrontendUrl(
        ['https://www.grihabandhu.com', 'http://localhost:3001'],
        'production',
      ),
    ).toBe('https://www.grihabandhu.com');
  });

  it('creates an opaque signed OAuth state and restores the auth mode', () => {
    const secret = 'test-secret';
    const state = encodeAuthModeState('development', secret);

    expect(state).not.toBe('auth_mode=development');
    expect(extractAuthModeFromState(state, secret)).toBe('development');
    expect(extractAuthModeFromState('auth_mode=development', secret)).toBe(
      'development',
    );
    expect(extractAuthModeFromState('tampered-state', secret)).toBe(
      'production',
    );
  });
});
