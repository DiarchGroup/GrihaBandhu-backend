import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

export type AuthMode = 'development' | 'production';

export const AUTH_MODE_COOKIE_NAME = 'auth_mode';
const LEGACY_AUTH_MODE_PREFIX = 'auth_mode=';

export function normalizeAuthMode(mode?: string | null): AuthMode {
  return mode === 'development' ? 'development' : 'production';
}

export function encodeAuthModeState(
  mode: AuthMode,
  signingSecret: string,
): string {
  const randomToken = randomBytes(16).toString('hex');
  const payload = `${randomToken}:${mode}`;
  const encodedPayload = Buffer.from(payload, 'utf8').toString('base64url');
  const signature = createHmac('sha256', signingSecret)
    .update(encodedPayload)
    .digest('hex');

  return `${encodedPayload}.${signature}`;
}

export function extractAuthModeFromState(
  state?: string | null,
  signingSecret?: string,
): AuthMode | undefined {
  if (!state) {
    return undefined;
  }

  if (state.startsWith(LEGACY_AUTH_MODE_PREFIX)) {
    const decodedState = decodeURIComponent(state);
    const mode = decodedState.split('=')[1];
    return normalizeAuthMode(mode);
  }

  if (!signingSecret) {
    return undefined;
  }

  const separatorIndex = state.lastIndexOf('.');
  if (separatorIndex <= 0) {
    return undefined;
  }

  const encodedPayload = state.slice(0, separatorIndex);
  const signature = state.slice(separatorIndex + 1);
  if (!encodedPayload || !signature) {
    return undefined;
  }

  const expectedSignature = createHmac('sha256', signingSecret)
    .update(encodedPayload)
    .digest('hex');

  try {
    const expectedBuffer = Buffer.from(expectedSignature, 'hex');
    const actualBuffer = Buffer.from(signature, 'hex');
    if (expectedBuffer.length !== actualBuffer.length) {
      return undefined;
    }

    timingSafeEqual(expectedBuffer, actualBuffer);
  } catch {
    return undefined;
  }

  try {
    const decodedPayload = Buffer.from(encodedPayload, 'base64url').toString(
      'utf8',
    );
    const [, mode] = decodedPayload.split(':');
    return normalizeAuthMode(mode);
  } catch {
    return undefined;
  }
}

export function resolveWorkosRedirectUri(
  mode: AuthMode,
  productionRedirectUri: string,
  developmentRedirectUri = 'http://localhost:3001/callback',
): string {
  return mode === 'development'
    ? developmentRedirectUri
    : productionRedirectUri;
}

export function resolveFrontendUrl(
  frontendUrls: string[],
  mode: AuthMode,
): string {
  if (mode === 'development') {
    return (
      frontendUrls.find((url) => url.includes('localhost')) ??
      'http://localhost:3001'
    );
  }

  return (
    frontendUrls.find((url) => !url.includes('localhost')) ??
    frontendUrls[0] ??
    'https://www.grihabandhu.com'
  );
}

export function extractAuthModeFromCookie(cookieHeader?: string): AuthMode {
  if (!cookieHeader) {
    return 'production';
  }

  for (const pair of cookieHeader.split(';')) {
    const [name, ...rest] = pair.trim().split('=');
    if (name === AUTH_MODE_COOKIE_NAME) {
      return normalizeAuthMode(rest.join('='));
    }
  }

  return 'production';
}
