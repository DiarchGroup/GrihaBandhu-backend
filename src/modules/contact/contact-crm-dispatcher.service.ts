import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { Diarch360Adapter } from '../../infrastructure/diarch360/diarch360.adapter';
import { ContactCrmSyncService } from './contact-crm-sync.service';
import {
  automaticScope,
  ContactCrmDispatchState,
  dueDeliveries,
} from './contact-crm-dispatch-state';

@Injectable()
export class ContactCrmDispatcherService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ContactCrmDispatcherService.name);
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  private stopping = false;
  private polling = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sync: ContactCrmSyncService,
    private readonly adapter: Diarch360Adapter,
    private readonly state: ContactCrmDispatchState,
  ) {}

  onApplicationBootstrap() {
    if (this.state.policy().enabled) this.schedule(0);
  }

  private schedule(delay: number) {
    this.timer = setTimeout(() => {
      this.running = this.poll();
      void this.running.finally(() => {
        this.running = undefined;
        if (!this.stopping) this.schedule(10_000);
      });
    }, delay);
    this.timer.unref();
  }

  async onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearTimeout(this.timer);
    await this.running;
  }

  // A durable DB scan, not request-bound fire-and-forget delivery.
  async poll() {
    const policy = this.state.policy();
    if (this.stopping || this.polling || !policy.enabled) return;
    this.polling = true;
    this.state.lastPollAt = new Date().toISOString();
    this.state.lastBatch = { selected: 0, synced: 0, unconfirmed: 0 };
    this.state.lastErrorCode = null;
    try {
      this.adapter.assertConfigured();
      const rows = await this.prisma.contact_crm_outbox.findMany({
        where: {
          AND: [
            automaticScope(policy.cutoff, policy.references),
            dueDeliveries(new Date()),
          ],
          contact: { consent_to_contact: true },
        },
        orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        take: 10,
        select: { contact_id: true },
      });
      this.state.lastBatch.selected = rows.length;
      for (const row of rows) {
        if (this.stopping) break;
        try {
          await this.sync.dispatchAutomatically(row.contact_id);
          this.state.lastBatch.synced++;
        } catch {
          this.state.lastBatch.unconfirmed++;
          this.state.lastErrorCode = 'delivery_unconfirmed';
        }
      }
    } catch {
      this.state.lastErrorCode = 'poll_failed';
      this.logger.warn(
        'CRM outbox poll unavailable; persisted enquiries retained',
      );
    } finally {
      this.polling = false;
    }
  }
}
