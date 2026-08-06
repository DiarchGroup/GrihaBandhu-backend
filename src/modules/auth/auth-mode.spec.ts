import { findRedirectUriOriginMismatch } from './auth-mode';

describe('findRedirectUriOriginMismatch', () => {
  const frontend = ['https://www.grihabandhu.com'];

  it('accepts a redirect on a configured frontend origin', () => {
    expect(
      findRedirectUriOriginMismatch(
        'https://www.grihabandhu.com/callback',
        frontend,
      ),
    ).toBeUndefined();
  });

  it('rejects a redirect pointing at the backend origin', () => {
    expect(
      findRedirectUriOriginMismatch(
        'http://18.61.148.28:3000/callback',
        frontend,
      ),
    ).toContain('is not one of FRONTEND_URLS');
  });

  it('treats a differing port as a different origin', () => {
    // The whole bug this guards: localhost hides it because cookies ignore the
    // port, so the check must not be that forgiving.
    expect(
      findRedirectUriOriginMismatch('http://localhost:3000/callback', [
        'http://localhost:3001',
      ]),
    ).toContain('is not one of FRONTEND_URLS');
  });

  it('rejects an empty redirect uri', () => {
    expect(findRedirectUriOriginMismatch('', frontend)).toContain('is empty');
  });

  it('rejects a non-absolute redirect uri', () => {
    expect(findRedirectUriOriginMismatch('/callback', frontend)).toContain(
      'not a valid absolute URL',
    );
  });

  it('stays quiet when no frontend origins are configured', () => {
    // FRONTEND_URLS being empty is its own misconfiguration; reporting it here
    // would turn one problem into two confusing ones.
    expect(
      findRedirectUriOriginMismatch('https://anything.example/callback', []),
    ).toBeUndefined();
  });
});
