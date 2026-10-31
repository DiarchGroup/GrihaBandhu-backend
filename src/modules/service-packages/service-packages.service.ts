import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import type {
  Prisma,
  service_package_versions,
} from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import {
  ArchiveServicePackageDto,
  CreateServicePackageDto,
  PublishServicePackageDto,
  ServicePackageContentDto,
  UpdateServicePackageDto,
} from './dto/service-package.dto';
const PAGE = 20;
function content(dto: ServicePackageContentDto) {
  return {
    title: dto.title,
    description: dto.description,
    scope_text: dto.scopeText,
    exclusions_text: dto.exclusionsText,
    terms_text: dto.termsText,
    price_inr: dto.priceInr ?? null,
  };
}
function visible(row: service_package_versions) {
  return {
    id: row.id,
    groupId: row.group_id,
    version: row.version,
    title: row.title,
    description: row.description,
    scopeText: row.scope_text,
    exclusionsText: row.exclusions_text,
    termsText: row.terms_text,
    priceInr: row.price_inr,
    currency: 'INR' as const,
    publishedAt: row.published_at,
  };
}
function operator(row: service_package_versions) {
  return {
    ...visible(row),
    status: row.status,
    revision: row.revision,
    approvalNote: row.approval_note,
    publishedBy: row.published_by,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
function revision(row: service_package_versions, expected: number) {
  if (row.revision !== expected)
    throw new ConflictException(
      'This package version changed. Refresh before saving.',
    );
}
@Injectable()
export class ServicePackagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}
  private admin(user: AuthenticatedUser) {
    if (!user?.isPlatformAdmin)
      throw new ForbiddenException('Requires platform admin access');
  }
  private async page(isPublic: boolean, cursor?: string) {
    const where = isPublic ? { status: 'PUBLISHED' } : {};
    const before = cursor
      ? await this.prisma.service_package_versions.findFirst({
          where: { ...where, id: cursor },
        })
      : null;
    if (cursor && !before)
      throw new NotFoundException(
        'The package catalog changed. Refresh its first page.',
      );
    const rows = await this.prisma.service_package_versions.findMany({
      where: {
        ...where,
        ...(before
          ? {
              OR: [
                { created_at: { lt: before.created_at } },
                { created_at: before.created_at, id: { lt: before.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: PAGE + 1,
    });
    return {
      items: rows.slice(0, PAGE).map(isPublic ? visible : operator),
      nextCursor: rows.length > PAGE ? rows[PAGE - 1].id : null,
    };
  }
  published(cursor?: string) {
    return this.page(true, cursor);
  }
  drafts(user: AuthenticatedUser, cursor?: string) {
    this.admin(user);
    return this.page(false, cursor);
  }
  async create(user: AuthenticatedUser, dto: CreateServicePackageDto) {
    this.admin(user);
    const values = content(dto);
    const hash = createHash('sha256')
      .update(
        JSON.stringify({ ...values, supersedesId: dto.supersedesId ?? null }),
      )
      .digest('hex');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`service-package-request:${dto.requestKey}`}))::text`;
      const prior = await tx.service_package_versions.findUnique({
        where: { request_key: dto.requestKey },
      });
      if (prior) {
        if (prior.input_hash !== hash || prior.created_by !== user.id)
          throw new ConflictException(
            'This package request key was used for different content',
          );
        return operator(prior);
      }
      const id = randomUUID();
      let groupId: string = id;
      let version = 1;
      if (dto.supersedesId) {
        const previous = await tx.service_package_versions.findUnique({
          where: { id: dto.supersedesId },
        });
        if (!previous)
          throw new NotFoundException('Previous package version not found');
        groupId = previous.group_id;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`service-package-group:${groupId}`}))::text`;
        const latest = await tx.service_package_versions.findFirst({
          where: { group_id: groupId },
          orderBy: { version: 'desc' },
        });
        if (
          latest?.id !== previous.id ||
          !['PUBLISHED', 'ARCHIVED'].includes(latest.status)
        )
          throw new ConflictException(
            'Create a new version only from the latest published or archived package; resolve its existing draft first',
          );
        version = latest.version + 1;
      }
      const row = await tx.service_package_versions.create({
        data: {
          id,
          group_id: groupId,
          version,
          request_key: dto.requestKey,
          input_hash: hash,
          ...values,
          created_by: user.id,
        },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          action: 'service_package.draft.create',
          resourceType: 'service_package_versions',
          resourceId: id,
          afterJson: {
            groupId,
            version,
            status: 'DRAFT',
            priceInr: row.price_inr,
          },
        },
        tx,
      );
      return operator(row);
    });
  }
  private async locked(tx: Prisma.TransactionClient, id: string) {
    const prior = await tx.service_package_versions.findUnique({
      where: { id },
    });
    if (!prior) throw new NotFoundException('Package version not found');
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`service-package-group:${prior.group_id}`}))::text`;
    return tx.service_package_versions.findUniqueOrThrow({ where: { id } });
  }
  async edit(
    id: string,
    user: AuthenticatedUser,
    dto: UpdateServicePackageDto,
  ) {
    this.admin(user);
    return this.prisma.$transaction(async (tx) => {
      const row = await this.locked(tx, id);
      revision(row, dto.expectedRevision);
      if (row.status !== 'DRAFT')
        throw new ConflictException(
          'Published and archived content is immutable; create a new version',
        );
      const updated = await tx.service_package_versions.update({
        where: { id, revision: dto.expectedRevision, status: 'DRAFT' },
        data: { ...content(dto), revision: { increment: 1 } },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          action: 'service_package.draft.edit',
          resourceType: 'service_package_versions',
          resourceId: id,
          beforeJson: operator(row),
          afterJson: operator(updated),
        },
        tx,
      );
      return operator(updated);
    });
  }
  async publish(
    id: string,
    user: AuthenticatedUser,
    dto: PublishServicePackageDto,
  ) {
    this.admin(user);
    if (
      dto.approvedForPublication !== true ||
      !dto.approvalNote ||
      dto.approvalNote.trim().length < 10
    )
      throw new BadRequestException(
        'Confirm operator-approved pricing, scope and terms with a meaningful approval reference',
      );
    return this.prisma.$transaction(async (tx) => {
      const row = await this.locked(tx, id);
      revision(row, dto.expectedRevision);
      if (row.status !== 'DRAFT')
        throw new ConflictException('Only a private draft can be published');
      if (
        row.title.trim().length < 3 ||
        row.description.trim().length < 3 ||
        row.scope_text.trim().length < 3 ||
        row.terms_text.trim().length < 10
      )
        throw new BadRequestException(
          'Complete the package scope, description and approved terms before publishing',
        );
      const latest = await tx.service_package_versions.findFirst({
        where: { group_id: row.group_id },
        orderBy: { version: 'desc' },
      });
      if (latest?.id !== id)
        throw new ConflictException('A newer package version exists');
      const previous = await tx.service_package_versions.findMany({
        where: { group_id: row.group_id, status: 'PUBLISHED' },
      });
      for (const version of previous) {
        const archived = await tx.service_package_versions.update({
          where: { id: version.id, status: 'PUBLISHED' },
          data: { status: 'ARCHIVED', revision: { increment: 1 } },
        });
        await this.audit.record(
          {
            actorUserId: user.id,
            action: 'service_package.version.superseded',
            resourceType: 'service_package_versions',
            resourceId: version.id,
            beforeJson: { status: version.status, revision: version.revision },
            afterJson: {
              status: archived.status,
              revision: archived.revision,
              supersededBy: id,
            },
          },
          tx,
        );
      }
      const updated = await tx.service_package_versions.update({
        where: { id, status: 'DRAFT', revision: dto.expectedRevision },
        data: {
          status: 'PUBLISHED',
          approval_note: dto.approvalNote.trim(),
          published_by: user.id,
          published_at: new Date(),
          revision: { increment: 1 },
        },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          action: 'service_package.publish',
          resourceType: 'service_package_versions',
          resourceId: id,
          beforeJson: { status: row.status, revision: row.revision },
          afterJson: {
            ...operator(updated),
            operatorApproved: true,
            checkoutEnabled: false,
            externalDelivery: false,
          },
        },
        tx,
      );
      return operator(updated);
    });
  }
  async archive(
    id: string,
    user: AuthenticatedUser,
    dto: ArchiveServicePackageDto,
  ) {
    this.admin(user);
    return this.prisma.$transaction(async (tx) => {
      const row = await this.locked(tx, id);
      revision(row, dto.expectedRevision);
      if (row.status === 'ARCHIVED')
        throw new ConflictException('This version is already archived');
      const updated = await tx.service_package_versions.update({
        where: { id, revision: dto.expectedRevision },
        data: { status: 'ARCHIVED', revision: { increment: 1 } },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          action: 'service_package.archive',
          resourceType: 'service_package_versions',
          resourceId: id,
          beforeJson: { status: row.status, revision: row.revision },
          afterJson: {
            status: updated.status,
            revision: updated.revision,
            note: dto.note,
          },
        },
        tx,
      );
      return operator(updated);
    });
  }
}
