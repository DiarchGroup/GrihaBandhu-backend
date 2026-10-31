import { createHash, randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { account_erasure_requests } from '../../generated/prisma/client';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import type {
  CreateErasureRequestDto,
  ErasureRevisionDto,
  ListPrivacyErasureRequestsDto,
  ReviewErasureRequestDto,
} from './erasure-request.dto';
const ACTIVE = ['REQUESTED', 'REVIEWING', 'AWAITING_POLICY'];
export const ERASURE_RETENTION_MESSAGE =
  'This records a request for review. No account, project, financial or audit records have been erased. Retention policy and execution require a separate authorized process.';
const publicRequest = (row: account_erasure_requests) => ({
  id: row.id,
  status: row.status,
  reason: row.reason,
  revision: row.revision,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  reviewedAt: row.reviewed_at,
  reviewNote: row.review_note,
});
@Injectable()
export class AccountErasureService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}
  private admin(user: AuthenticatedUser) {
    if (!user.isPlatformAdmin)
      throw new ForbiddenException('Requires platform admin access');
  }
  async create(userId: string, dto: CreateErasureRequestDto) {
    const hash = createHash('sha256').update(dto.reason.trim()).digest('hex');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`erasure:${userId}`}))::text`;
      const existing = await tx.account_erasure_requests.findUnique({
        where: {
          user_id_request_key: { user_id: userId, request_key: dto.requestKey },
        },
      });
      if (existing) {
        if (existing.input_hash !== hash)
          throw new ConflictException(
            'This request key was used for a different reason',
          );
        return publicRequest(existing);
      }
      if (
        await tx.account_erasure_requests.findFirst({
          where: { user_id: userId, status: { in: ACTIVE } },
        })
      )
        throw new ConflictException(
          'An active erasure request already exists. Review or withdraw it first.',
        );
      const created = await tx.account_erasure_requests.create({
        data: {
          id: randomUUID(),
          user_id: userId,
          request_key: dto.requestKey,
          input_hash: hash,
          reason: dto.reason.trim(),
        },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'account.erasure.request',
          resourceType: 'account_erasure_requests',
          resourceId: created.id,
          afterJson: { status: created.status, revision: created.revision },
        },
        tx,
      );
      return publicRequest(created);
    });
  }
  async own(userId: string, before?: string) {
    const cursor = before
      ? await this.prisma.account_erasure_requests.findFirst({
          where: { id: before, user_id: userId },
        })
      : null;
    if (before && !cursor)
      throw new NotFoundException('Request cursor not found');
    const rows = await this.prisma.account_erasure_requests.findMany({
      where: {
        user_id: userId,
        ...(cursor
          ? {
              OR: [
                { created_at: { lt: cursor.created_at } },
                { created_at: cursor.created_at, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    return {
      items: rows.map(publicRequest),
      nextBefore: rows.length === 50 ? rows[49].id : null,
      executionSupported: false,
      retainedRecordsMessage: ERASURE_RETENTION_MESSAGE,
    };
  }
  async withdraw(userId: string, id: string, dto: ErasureRevisionDto) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`erasure:${userId}`}))::text`;
      const row = await tx.account_erasure_requests.findFirst({
        where: { id, user_id: userId },
      });
      if (!row) throw new NotFoundException('Erasure request not found');
      if (row.status === 'WITHDRAWN' && row.revision === dto.revision + 1)
        return publicRequest(row);
      if (row.revision !== dto.revision || !ACTIVE.includes(row.status))
        throw new ConflictException(
          'The erasure request changed. Refresh before withdrawing.',
        );
      const updated = await tx.account_erasure_requests.update({
        where: { id, user_id: userId, revision: dto.revision },
        data: { status: 'WITHDRAWN', revision: { increment: 1 } },
      });
      await this.audit.record(
        {
          actorUserId: userId,
          action: 'account.erasure.withdraw',
          resourceType: 'account_erasure_requests',
          resourceId: id,
          afterJson: { status: updated.status, revision: updated.revision },
        },
        tx,
      );
      return publicRequest(updated);
    });
  }
  async list(user: AuthenticatedUser, query: ListPrivacyErasureRequestsDto) {
    this.admin(user);
    const cursor = query.before
      ? await this.prisma.account_erasure_requests.findUnique({
          where: { id: query.before },
        })
      : null;
    if (query.before && !cursor)
      throw new NotFoundException('Request cursor not found');
    const rows = await this.prisma.account_erasure_requests.findMany({
      where: {
        ...(query.status
          ? { status: query.status }
          : { status: { in: ACTIVE } }),
        ...(cursor
          ? {
              OR: [
                { created_at: { lt: cursor.created_at } },
                { created_at: cursor.created_at, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: 50,
      include: { users: { select: { name: true, email: true } } },
    });
    return {
      items: rows.map((row) => ({ ...publicRequest(row), account: row.users })),
      nextBefore: rows.length === 50 ? rows[49].id : null,
      executionSupported: false,
      retainedRecordsMessage: ERASURE_RETENTION_MESSAGE,
    };
  }
  async review(
    user: AuthenticatedUser,
    id: string,
    dto: ReviewErasureRequestDto,
  ) {
    this.admin(user);
    const request = await this.prisma.account_erasure_requests.findUnique({
      where: { id },
      select: { user_id: true },
    });
    if (!request) throw new NotFoundException('Erasure request not found');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`erasure:${request.user_id}`}))::text`;
      const row = await tx.account_erasure_requests.findUnique({
        where: { id },
      });
      if (!row) throw new NotFoundException('Erasure request not found');
      if (
        row.revision === dto.revision + 1 &&
        row.status === dto.status &&
        row.review_note === dto.note.trim() &&
        row.reviewed_by === user.id
      )
        return publicRequest(row);
      if (row.revision !== dto.revision || !ACTIVE.includes(row.status))
        throw new ConflictException(
          'The erasure request changed. Refresh before recording review.',
        );
      const updated = await tx.account_erasure_requests.update({
        where: { id, revision: dto.revision },
        data: {
          status: dto.status,
          review_note: dto.note.trim(),
          reviewed_by: user.id,
          reviewed_at: new Date(),
          revision: { increment: 1 },
        },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          action: 'account.erasure.review',
          resourceType: 'account_erasure_requests',
          resourceId: id,
          afterJson: { status: updated.status, revision: updated.revision },
        },
        tx,
      );
      return publicRequest(updated);
    });
  }
}
