import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '../../generated/prisma/client';

export function automaticScope(
  cutoff: Date,
  references: string[],
): Prisma.contact_crm_outboxWhereInput {
  return {
    OR: [{ created_at: { gte: cutoff } }, { contact_id: { in: references } }],
  };
}

export function dueDeliveries(now: Date): Prisma.contact_crm_outboxWhereInput {
  return {
    OR: [
      {
        status: { in: ['pending', 'uncertain'] },
        OR: [{ lease_until: null }, { lease_until: { lte: now } }],
      },
      {
        status: 'sending',
        OR: [{ lease_until: null }, { lease_until: { lte: now } }],
      },
    ],
  };
}

// Persistent retry time uses lease_until while uncertain; while sending it is a lease.
export function retryAt(attempts: number, now: Date): Date {
  return new Date(
    now.getTime() +
      Math.min(3_600_000, 30_000 * 2 ** Math.min(Math.max(attempts - 1, 0), 7)),
  );
}

@Injectable()
export class ContactCrmDispatchState {
  lastPollAt: string | null = null;
  lastErrorCode: 'poll_failed' | 'delivery_unconfirmed' | null = null;
  lastBatch = { selected: 0, synced: 0, unconfirmed: 0 };

  constructor(private readonly config: ConfigService) {}

  policy() {
    const value = this.config.get<string>('diarch360.autoDispatchFrom') ?? '';
    const cutoff = new Date(value);
    const references =
      this.config.get<string[]>('diarch360.autoIncludeReferences') ?? [];
    return {
      enabled:
        this.config.get<boolean>('diarch360.enabled') === true &&
        this.config.get<boolean>('diarch360.autoDispatchEnabled') === true &&
        Number.isFinite(cutoff.getTime()),
      cutoff,
      references,
    };
  }

  snapshot() {
    const policy = this.policy();
    return {
      enabled: policy.enabled,
      from: Number.isFinite(policy.cutoff.getTime())
        ? policy.cutoff.toISOString()
        : null,
      approvedBacklogCount: policy.references.length,
      lastPollAt: this.lastPollAt,
      lastErrorCode: this.lastErrorCode,
      lastBatch: { ...this.lastBatch },
    };
  }
}
