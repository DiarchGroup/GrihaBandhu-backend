import { createHash } from 'node:crypto';
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import { PrismaService } from '../prisma/prisma.service';

/** Shared fixed-window counters. Raw IPs, identities and route keys are never stored. */
@Injectable()
export class PostgresThrottlerStorage implements ThrottlerStorage {
  private cleanupAfter = 0;
  private readonly logger = new Logger(PostgresThrottlerStorage.name);
  constructor(private readonly prisma: PrismaService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const digest = createHash('sha256')
      .update(JSON.stringify([throttlerName, key]))
      .digest('hex');
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{
          total_hits: number;
          expires_at: Date;
          blocked_until: Date | null;
          clock: Date;
        }>
      >`
        INSERT INTO request_rate_limits (key_hash, total_hits, expires_at, blocked_until)
        VALUES (${digest}, 1, statement_timestamp() + (${ttl} * interval '1 millisecond'), NULL)
        ON CONFLICT (key_hash) DO UPDATE SET
          total_hits = CASE
            WHEN request_rate_limits.blocked_until > statement_timestamp() THEN request_rate_limits.total_hits
            WHEN request_rate_limits.expires_at <= statement_timestamp() OR request_rate_limits.blocked_until IS NOT NULL THEN 1
            ELSE request_rate_limits.total_hits + 1 END,
          expires_at = CASE
            WHEN request_rate_limits.blocked_until > statement_timestamp() THEN request_rate_limits.expires_at
            WHEN request_rate_limits.expires_at <= statement_timestamp() OR request_rate_limits.blocked_until IS NOT NULL THEN statement_timestamp() + (${ttl} * interval '1 millisecond')
            ELSE request_rate_limits.expires_at END,
          blocked_until = CASE
            WHEN request_rate_limits.blocked_until > statement_timestamp() THEN request_rate_limits.blocked_until
            WHEN request_rate_limits.expires_at <= statement_timestamp() OR request_rate_limits.blocked_until IS NOT NULL THEN NULL
            WHEN request_rate_limits.total_hits + 1 > ${limit} THEN statement_timestamp() + (${blockDuration} * interval '1 millisecond')
            ELSE NULL END
        RETURNING total_hits, expires_at, blocked_until, statement_timestamp() AS clock`;
      const row = rows[0];
      if (!row) throw new Error('Missing counter');
      if (Date.now() >= this.cleanupAfter) {
        this.cleanupAfter = Date.now() + 60_000;
        // Bounded cleanup; concurrent nodes can clean safely without retaining identity history.
        void this.prisma
          .$executeRaw`DELETE FROM request_rate_limits WHERE expires_at < statement_timestamp()
          AND (blocked_until IS NULL OR blocked_until < statement_timestamp()) AND key_hash IN (
          SELECT key_hash FROM request_rate_limits WHERE expires_at < statement_timestamp()
          AND (blocked_until IS NULL OR blocked_until < statement_timestamp()) LIMIT 500
        )`.catch(() => this.logger.warn('Rate-limit counter cleanup failed'));
      }
      const seconds = (date: Date) =>
        Math.max(0, Math.ceil((date.getTime() - row.clock.getTime()) / 1000));
      return {
        totalHits: row.total_hits,
        timeToExpire: seconds(row.expires_at),
        isBlocked: !!row.blocked_until && row.blocked_until > row.clock,
        timeToBlockExpire: row.blocked_until ? seconds(row.blocked_until) : 0,
      };
    } catch {
      throw new ServiceUnavailableException(
        'Request limiting is temporarily unavailable. Try again later.',
      );
    }
  }
}
