import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { CreateFranchiseApplicationDto } from './dto/create-franchise-application.dto';
function phone(value: string) {
  if (!/^\+?[\d\s().-]+$/.test(value))
    throw new BadRequestException(
      'Enter a valid phone number with country code outside India',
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
export class FranchiseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}
  async create(
    dto: CreateFranchiseApplicationDto,
  ): Promise<{ reference: string; status: 'received' }> {
    const normalized = {
      name: dto.name.trim().replace(/\s+/g, ' '),
      phone: phone(dto.phone.trim()),
      city: dto.city?.trim() || null,
    };
    const hash = createHash('sha256')
      .update(JSON.stringify(normalized))
      .digest('hex');
    return this.prisma.$transaction(async (tx) => {
      if (dto.idempotencyKey) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`franchise-capture:${dto.idempotencyKey}`}))::text`;
        const existing = await tx.franchise_applications.findUnique({
          where: { request_key: dto.idempotencyKey },
        });
        if (existing) {
          if (existing.input_hash !== hash)
            throw new ConflictException(
              'This application reference was already used for different details',
            );
          return { reference: existing.id, status: 'received' as const };
        }
      }
      const row = await tx.franchise_applications.create({
        data: {
          id: `franchise_${randomUUID()}`,
          name: normalized.name,
          phone: normalized.phone,
          city: normalized.city,
          request_key: dto.idempotencyKey,
          input_hash: hash,
          created_at: new Date().toISOString(),
        },
      });
      await this.audit.record(
        {
          action: 'franchise.capture',
          resourceType: 'franchise_applications',
          resourceId: row.id,
          afterJson: { status: 'received' },
        },
        tx,
      );
      return { reference: row.id, status: 'received' as const };
    });
  }
}
