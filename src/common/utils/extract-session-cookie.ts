import { Request } from 'express';

export function extractSessionCookie(request: Request): string | undefined {
  const header = request.headers.cookie;
  if (!header) {
    return undefined;
  }
  for (const pair of header.split(';')) {
    const [name, ...rest] = pair.trim().split('=');
    if (name === 'wos_session') {
      return decodeURIComponent(rest.join('='));
    }
  }
  return undefined;
}
