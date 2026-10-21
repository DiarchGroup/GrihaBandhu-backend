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

@Injectable()
export class ContactCrmSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adapter: Diarch360Adapter,
    private readonly audit: AuditLogService,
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
      automaticDelivery: false,
    };
  }

  // Explicit platform-admin operation. No timer or automatic provider sends.
  async dispatch(id: string, user?: AuthenticatedUser) {
    if (!user?.isPlatformAdmin || !user.id)
      throw new ForbiddenException('Requires platform admin access');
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
    const claim = await this.prisma.contact_crm_outbox.updateMany({
      where: {
        contact_id: id,
        OR: [
          { status: { in: ['pending', 'failed', 'uncertain'] } },
          { status: 'sending', lease_until: { lt: now } },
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
        actor_id: user.id,
        action: 'crm.attempt',
        after_json: { status: 'sending' },
      },
    });
    await this.audit.record({
      actorUserId: user.id,
      action: 'contact.crm.attempt',
      resourceType: 'contact_messages',
      resourceId: id,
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
          lease_until: null,
          lease_token: null,
        },
      });
      if (recorded.count === 1) {
        await this.prisma.contact_events.create({
          data: {
            id: randomUUID(),
            contact_id: id,
            actor_id: user.id,
            action: 'crm.unconfirmed',
            after_json: { code },
          },
        });
        await this.audit.record({
          actorUserId: user.id,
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
          actor_id: user.id,
          action: 'crm.synced',
          after_json: { leadId },
        },
      });
    });
    await this.audit.record({
      actorUserId: user.id,
      action: 'contact.crm.synced',
      resourceType: 'contact_messages',
      resourceId: id,
      afterJson: { leadId },
    });
    return { status: 'synced', leadId };
  }
}
