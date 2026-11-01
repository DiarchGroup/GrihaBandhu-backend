import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { gst_rates } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateGstRateDto } from './dto/create-gst-rate.dto';

@Injectable()
export class GstRatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
  ) {}

  findAll(hsnSacCode?: string): Promise<gst_rates[]> {
    return this.prisma.gst_rates.findMany({
      where: hsnSacCode ? { hsn_sac_code: hsnSacCode } : {},
      orderBy: [{ hsn_sac_code: 'asc' }, { effective_from: 'desc' }],
    });
  }

  async findOne(id: string): Promise<gst_rates> {
    const rate = await this.prisma.gst_rates.findFirst({ where: { id } });
    if (!rate) {
      throw new NotFoundException(`GST rate ${id} not found`);
    }
    return rate;
  }

  // The currently-active rate for a code — create() guarantees at most one
  // open-ended (effective_to: null) row per code, so this is the row a
  // calculator should apply "as of now." Returns null (not a 404) when no
  // rate has ever been configured for the code — GstCalculatorService treats
  // that as "fall back to the flat rate," not an error.
  findApplicable(
    hsnSacCode: string,
    client: Pick<PrismaService, 'gst_rates'> = this.prisma,
  ): Promise<gst_rates | null> {
    return client.gst_rates.findFirst({
      where: { hsn_sac_code: hsnSacCode, effective_to: null },
    });
  }

  // Not organization-scoped: an HSN/SAC rate is a national tax figure shared
  // by every tenant, so — like addRate() on materials — a new entry closes
  // the prior open-ended one for the same code rather than editing it.
  async create(
    dto: CreateGstRateDto,
    actorUserId?: string,
  ): Promise<gst_rates> {
    return this.prisma.$transaction(async (tx) => {
      // Serialize writes for this shared code, including the first-ever entry.
      // Closing history and inserting its replacement must commit together.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`gst-rate:${dto.hsnSacCode}`}))::text`;
      const current = await tx.gst_rates.findFirst({
        where: { hsn_sac_code: dto.hsnSacCode, effective_to: null },
      });
      // A repeated/lost-response submission of the current rate is a no-op,
      // not a second history entry or audit event.
      if (current?.rate_percent === dto.ratePercent) return current;
      const now = new Date();
      await tx.gst_rates.updateMany({
        where: { hsn_sac_code: dto.hsnSacCode, effective_to: null },
        data: { effective_to: now },
      });
      const created = await tx.gst_rates.create({
        data: {
          id: `gst_rate_${randomUUID()}`,
          hsn_sac_code: dto.hsnSacCode,
          rate_percent: dto.ratePercent,
          effective_from: now,
        },
      });
      await this.auditLogService.record(
        {
          actorUserId,
          action: 'gst_rate.create',
          resourceType: 'gst_rates',
          resourceId: created.id,
          afterJson: created,
        },
        tx,
      );
      return created;
    });
  }
}
