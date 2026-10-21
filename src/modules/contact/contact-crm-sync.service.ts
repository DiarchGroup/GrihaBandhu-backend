import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import {
  CrmDeliveryError,
  Diarch360Adapter,
} from '../../infrastructure/diarch360/diarch360.adapter';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import {
  automaticScope,
  ContactCrmDispatchState,
  dueDeliveries,
  retryAt,
} from './contact-crm-dispatch-state';

@Injectable()
export class ContactCrmSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adapter: Diarch360Adapter,
    private readonly audit: AuditLogService,
    private readonly dispatchState: ContactCrmDispatchState,
  ) {}

  status(user?: AuthenticatedUser) {
    if (!user?.isPlatformAdmin || !user.id)
      throw new ForbiddenException('Requires platform admin access');
    let enabled = true;
    try {
      this.adapter.assertConfigured();
    } catch {
      enabled = false;
    }
    return {
      enabled,
      systemOfRecord: 'Diarch360',
      direction: 'one-way',
      automaticDelivery: enabled && this.dispatchState.policy().enabled,
      automaticDispatch: this.dispatchState.snapshot(),
    };
  }

  // Manual retry remains privileged and may deliberately bypass automatic backoff/scope.
  async dispatch(id: string, user?: AuthenticatedUser) {
    if (!user?.isPlatformAdmin || !user.id)
      throw new ForbiddenException('Requires platform admin access');
    return this.deliver(id, user.id);
  }

  // Internal worker entry point only: no HTTP endpoint or impersonated admin.
  async dispatchAutomatically(id: string) {
    if (!this.dispatchState.policy().enabled)
      throw new ServiceUnavailableException(
        'Automatic CRM dispatch is disabled',
      );
    return this.deliver(id);
  }

  private async deliver(id: string, actorId?: string) {
    const contact = await this.prisma.contact_messages.findUnique({
      where: { id },
      include: { crm_delivery: true },
    });
    if (!contact?.crm_delivery)
      throw new NotFoundException('Enquiry handoff not found');
    if (contact.crm_delivery.status === 'synced')
      return { status: 'synced', leadId: contact.crm_delivery.crm_lead_id };
    if (!contact.consent_to_contact)
      throw new BadRequestException(
        'This enquiry has no permission for CRM handoff',
      );
    this.adapter.assertConfigured();
    const now = new Date();
    const leaseToken = randomUUID();
    const policy = this.dispatchState.policy();
    const claim = await this.prisma.contact_crm_outbox.updateMany({
      where: {
        contact_id: id,
        contact: { consent_to_contact: true },
        attempts: contact.crm_delivery.attempts,
        ...(actorId
          ? {}
          : {
              AND: [
                automaticScope(policy.cutoff, policy.references),
                dueDeliveries(now),
              ],
            }),
        OR: [
          { status: { in: ['pending', 'failed', 'uncertain'] } },
          {
            status: 'sending',
            OR: [{ lease_until: null }, { lease_until: { lte: now } }],
          },
        ],
      },
      data: {
        status: 'sending',
        lease_token: leaseToken,
        lease_until: new Date(now.getTime() + 60000),
        attempts: { increment: 1 },
      },
    });
    if (claim.count !== 1)
      throw new ConflictException('CRM handoff is already in progress');
    await this.prisma.contact_events.create({
      data: {
        id: randomUUID(),
        contact_id: id,
        actor_id: actorId,
        action: 'crm.attempt',
        after_json: {
          status: 'sending',
          mode: actorId ? 'manual' : 'automatic',
        },
      },
    });
    await this.audit.record({
      actorUserId: actorId,
      action: 'contact.crm.attempt',
      resourceType: 'contact_messages',
      resourceId: id,
      afterJson: { mode: actorId ? 'manual' : 'automatic' },
    });
    let leadId: string;
    try {
      ({ leadId } = await this.adapter.send(contact));
    } catch (error) {
      const code = error instanceof CrmDeliveryError ? error.code : 'uncertain';
      const recorded = await this.prisma.contact_crm_outbox.updateMany({
        where: { contact_id: id, status: 'sending', lease_token: leaseToken },
        data: {
          status: code === 'uncertain' ? 'uncertain' : 'failed',
          last_error_code: code,
          lease_until:
            code === 'uncertain'
              ? retryAt(contact.crm_delivery.attempts + 1, new Date())
              : null,
          lease_token: null,
        },
      });
      if (recorded.count === 1) {
        await this.prisma.contact_events.create({
          data: {
            id: randomUUID(),
            contact_id: id,
            actor_id: actorId,
            action: 'crm.unconfirmed',
            after_json: { code },
          },
        });
        await this.audit.record({
          actorUserId: actorId,
          action: 'contact.crm.unconfirmed',
          resourceType: 'contact_messages',
          resourceId: id,
          afterJson: { code },
        });
      }
      throw new ServiceUnavailableException(
        'Enquiry is saved. CRM handoff is unconfirmed; retry uses the same enquiry reference',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      const acknowledged = await tx.contact_crm_outbox.updateMany({
        where: { contact_id: id, status: 'sending', lease_token: leaseToken },
        data: {
          status: 'synced',
          crm_lead_id: leadId,
          last_error_code: null,
          lease_until: null,
          lease_token: null,
        },
      });
      if (acknowledged.count !== 1)
        throw new ConflictException(
          'CRM handoff lease changed; refresh its current status',
        );
      await tx.contact_events.create({
        data: {
          id: randomUUID(),
          contact_id: id,
          actor_id: actorId,
          action: 'crm.synced',
          after_json: { leadId },
        },
      });
    });
    await this.audit.record({
      actorUserId: actorId,
      action: 'contact.crm.synced',
      resourceType: 'contact_messages',
      resourceId: id,
      afterJson: { leadId },
    });
    return { status: 'synced', leadId };
  }
}
