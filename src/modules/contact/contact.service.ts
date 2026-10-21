import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { contact_messages } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateContactMessageDto } from './dto/create-contact-message.dto';

function normalizePhone(value: string): string {
  if (!/^\+?[\d\s().-]+$/.test(value))
    throw new BadRequestException(
      'Enter a valid phone number, including country code for numbers outside India',
    );
  let digits = value.replace(/\D/g, '');
  if (!value.startsWith('+')) {
    if (digits.length === 11 && digits.startsWith('0'))
      digits = digits.slice(1);
    if (digits.length === 10) digits = `91${digits}`;
    else if (!(digits.length === 12 && digits.startsWith('91')))
      throw new BadRequestException(
        'Include the country code for numbers outside India',
      );
  }
  if (!/^[1-9]\d{7,14}$/.test(digits))
    throw new BadRequestException('Enter a valid phone number');
  return `+${digits}`;
}

@Injectable()
export class ContactService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}

  async create(
    dto: CreateContactMessageDto,
  ): Promise<{ reference: string; status: 'received' }> {
    const data = {
      name: dto.name.trim().replace(/\s+/g, ' '),
      phone: normalizePhone(dto.phone.trim()),
      email: dto.email?.trim().toLowerCase() || null,
      city: dto.city?.trim() || null,
      plot_size: dto.plotSize?.trim() || null,
      help_type: dto.helpType.trim(),
      message: dto.message?.trim() || null,
      source: dto.source ?? 'contact',
      intent: dto.intent ?? 'general',
      timeframe: dto.timeframe ?? null,
      consent_to_contact: dto.consentToContact === true,
    };
    const captureHash = createHash('sha256')
      .update(JSON.stringify(data))
      .digest('hex');
    const receipt = (row: Pick<contact_messages, 'id' | 'capture_hash'>) => {
      if (row.capture_hash !== captureHash)
        throw new ConflictException(
          'This capture reference was already used for a different enquiry',
        );
      return { reference: row.id, status: 'received' as const };
    };
    if (dto.idempotencyKey) {
      const existing = await this.prisma.contact_messages.findUnique({
        where: { idempotency_key: dto.idempotencyKey },
      });
      if (existing) return receipt(existing);
    }
    try {
      const row = await this.prisma.contact_messages.create({
        data: {
          ...data,
          id: `contact_${randomUUID()}`,
          created_at: new Date().toISOString(),
          idempotency_key: dto.idempotencyKey,
          capture_hash: captureHash,
          events: {
            create: {
              id: randomUUID(),
              action: 'captured',
              after_json: {
                crmDelivery: data.consent_to_contact
                  ? 'pending'
                  : 'blocked_consent',
                source: data.source,
                intent: data.intent,
              },
            },
          },
          crm_delivery: {
            create: {
              id: randomUUID(),
              status: data.consent_to_contact ? 'pending' : 'blocked_consent',
            },
          },
        },
      });
      await this.audit.record({
        action: 'contact.capture',
        resourceType: 'contact_messages',
        resourceId: row.id,
        afterJson: {
          crmDelivery: data.consent_to_contact ? 'pending' : 'blocked_consent',
          source: data.source,
          intent: data.intent,
        },
      });
      return receipt(row);
    } catch (error: unknown) {
      // The unique key also covers two requests arriving before either lookup completes.
      if (
        dto.idempotencyKey &&
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        const existing = await this.prisma.contact_messages.findUnique({
          where: { idempotency_key: dto.idempotencyKey },
        });
        if (existing) return receipt(existing);
      }
      throw error;
    }
  }

  async findAll(page = 1, limit = 20, user?: AuthenticatedUser) {
    this.assertAdmin(user);
    const safePage = Number.isInteger(page) && page > 0 ? page : 1;
    const safeLimit =
      Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 20;
    return this.prisma.contact_messages.findMany({
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
      orderBy: { created_at: 'desc' },
      omit: { capture_hash: true, idempotency_key: true },
      include: { crm_delivery: { omit: { lease_token: true } } },
    });
  }

  async history(id: string, user?: AuthenticatedUser) {
    this.assertAdmin(user);
    if (!(await this.prisma.contact_messages.findUnique({ where: { id } })))
      throw new NotFoundException('Enquiry not found');
    return this.prisma.contact_events.findMany({
      where: { contact_id: id },
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    });
  }

  private assertAdmin(user?: AuthenticatedUser) {
    if (!user?.isPlatformAdmin || !user.id)
      throw new ForbiddenException('Requires platform admin access');
  }
}
