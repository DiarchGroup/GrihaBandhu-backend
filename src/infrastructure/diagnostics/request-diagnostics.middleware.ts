import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { privacySafeSignal } from './diagnostics';
import { requestContext } from './request-context';
const methods = new Set([
  'GET',
  'POST',
  'PATCH',
  'PUT',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);
export function requestDiagnostics(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  // Always server-generated: caller headers cannot inject correlation or log contents.
  const requestId = randomUUID();
  const started = performance.now();
  response.setHeader('X-Request-ID', requestId);
  let finished = false;
  const emit = (aborted: boolean) =>
    requestContext.run({ requestId }, () => {
      const route = (request.route as { path?: unknown } | undefined)?.path;
      privacySafeSignal(
        aborted ? 'http_request_aborted' : 'http_request_completed',
        {
          method: methods.has(request.method) ? request.method : 'OTHER',
          route:
            typeof route === 'string' && route.startsWith('/')
              ? route
              : 'unmatched',
          status: aborted ? 499 : response.statusCode,
          durationMs: Math.round(performance.now() - started),
        },
      );
    });
  response.once('finish', () => {
    finished = true;
    emit(false);
  });
  response.once('close', () => {
    if (!finished) emit(true);
  });
  requestContext.run({ requestId }, next);
}
