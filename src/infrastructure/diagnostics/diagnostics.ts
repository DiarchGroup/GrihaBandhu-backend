import { Logger } from '@nestjs/common';
import { currentRequestId } from './request-context';
const logger = new Logger('Diagnostics');
const allowedFields = new Set([
  'status',
  'kind',
  'count',
  'queueAgeMs',
  'durationMs',
  'method',
  'route',
  'operation',
  'driver',
  'reason',
  'errorCode',
  'rows',
  'batches',
  'attempts',
  'expiredCount',
  'queueAgeBucket',
  'ageMs',
  'previousStatus',
  'nextStatus',
]);
/** Fixed diagnostics only. Never pass bodies, identifiers, keys, URLs or raw errors. */
export function privacySafeSignal(
  event: string,
  fields: Record<string, string | number | boolean | null> = {},
): void {
  if (!/^[a-z][a-z0-9_]{0,80}$/.test(event)) return;
  const safe: Record<string, string | number | boolean | null> = { event };
  for (const [key, value] of Object.entries(fields)) {
    if (!allowedFields.has(key)) continue;
    if (typeof value === 'number' && !Number.isFinite(value)) continue;
    if (typeof value === 'string') {
      if (value.length > 240 || /[\r\n]/.test(value)) continue;
      safe[key] = value;
    } else safe[key] = value;
  }
  const requestId = currentRequestId();
  if (requestId) safe.requestId = requestId;
  logger.log(JSON.stringify(safe));
}
