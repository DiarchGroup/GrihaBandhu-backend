import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type contractor_roster,
  type contractor_plans,
} from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { EffectiveAccessResolver } from '../../infrastructure/authorization/effective-access-resolver.service';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import {
  CancelContractorPlanDto,
  CreateContractorDto,
  CreateContractorPlanDto,
  UpdateContractorDto,
} from './dto/contractors.dto';
const PAGE_SIZE = 20;
const publicFields = {
  id: true,
  name: true,
  trade: true,
  city: true,
  availability: true,
  status: true,
  internal_review: true,
  revision: true,
} as const;
type PublicRoster = Pick<contractor_roster, keyof typeof publicFields>;
const publicRoster = (row: PublicRoster) => ({
  id: row.id,
  name: row.name,
  trade: row.trade,
  city: row.city,
  availability: row.availability,
  status: row.status,
  internalReview: row.internal_review,
  revision: row.revision,
});
const privateRoster = (row: contractor_roster) => ({
  ...publicRoster(row),
  contactDetails: row.contact_details,
  notes: row.notes,
  reviewNote: row.review_note,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});
const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const optional = (value?: string | null) => value?.trim() || null;
@Injectable()
export class ContractorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
    private readonly access: ProjectAccessResolver,
    private readonly permissions: EffectiveAccessResolver,
  ) {}
  async roster(user: AuthenticatedUser, cursor?: string) {
    const organizationId = requireOrganizationId(user);
    if (
      cursor &&
      !(await this.prisma.contractor_roster.findFirst({
        where: { id: cursor, organization_id: organizationId },
      }))
    )
      throw new NotFoundException('Contractor cursor not found');
    const rows = await this.prisma.contractor_roster.findMany({
      where: { organization_id: organizationId },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      cursor: cursor ? { id: cursor } : undefined,
      skip: cursor ? 1 : undefined,
      take: PAGE_SIZE + 1,
    });
    return {
      items: rows.slice(0, PAGE_SIZE).map(privateRoster),
      nextCursor: rows.length > PAGE_SIZE ? rows[PAGE_SIZE - 1].id : null,
    };
  }
  async create(user: AuthenticatedUser, dto: CreateContractorDto) {
    const organizationId = requireOrganizationId(user);
    const data = {
      name: dto.name,
      trade: dto.trade,
      city: dto.city,
      contact_details: optional(dto.contactDetails),
      notes: optional(dto.notes),
      availability: dto.availability ?? 'UNKNOWN',
    };
    const hash = digest(data);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`contractor-request:${organizationId}:${dto.requestKey}`}))::text`;
      const existing = await tx.contractor_roster.findUnique({
        where: {
          organization_id_request_key: {
            organization_id: organizationId,
            request_key: dto.requestKey,
          },
          organization_id: organizationId,
        },
      });
      if (existing) {
        if (existing.input_hash !== hash || existing.created_by !== user.id)
          throw new ConflictException(
            'This contractor request key belongs to another submission',
          );
        return privateRoster(existing);
      }
      const row = await tx.contractor_roster.create({
        data: {
          id: randomUUID(),
          organization_id: organizationId,
          request_key: dto.requestKey,
          input_hash: hash,
          created_by: user.id,
          ...data,
        },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          organizationId,
          action: 'contractor.roster.create',
          resourceType: 'contractor_roster',
          resourceId: row.id,
          afterJson: row,
        },
        tx,
      );
      return privateRoster(row);
    });
  }
  async update(id: string, user: AuthenticatedUser, dto: UpdateContractorDto) {
    const organizationId = requireOrganizationId(user);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`contractor:${id}`}))::text`;
      const before = await tx.contractor_roster.findFirst({
        where: { id, organization_id: organizationId },
      });
      if (!before) throw new NotFoundException('Contractor record not found');
      if (before.revision !== dto.expectedRevision)
        throw new ConflictException(
          'Contractor record changed. Refresh it before saving your edits.',
        );
      const identityChanged =
        (dto.name !== undefined && dto.name !== before.name) ||
        (dto.trade !== undefined && dto.trade !== before.trade) ||
        (dto.city !== undefined && dto.city !== before.city) ||
        (dto.contactDetails !== undefined &&
          optional(dto.contactDetails) !== before.contact_details);
      const internalReview =
        dto.internalReview ??
        (identityChanged ? 'NOT_REVIEWED' : before.internal_review);
      const reviewNote =
        dto.reviewNote !== undefined
          ? optional(dto.reviewNote)
          : identityChanged
            ? null
            : before.review_note;
      if (
        internalReview === 'REVIEWED' &&
        (!reviewNote || reviewNote.length < 3)
      )
        throw new BadRequestException(
          'Record an operator note before marking the internal review complete. This does not verify professional credentials.',
        );
      const data = {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.trade !== undefined ? { trade: dto.trade } : {}),
        ...(dto.city !== undefined ? { city: dto.city } : {}),
        ...(dto.contactDetails !== undefined
          ? { contact_details: optional(dto.contactDetails) }
          : {}),
        ...(dto.notes !== undefined ? { notes: optional(dto.notes) } : {}),
        ...(dto.availability !== undefined
          ? { availability: dto.availability }
          : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        internal_review: internalReview,
        review_note: reviewNote,
      };
      const changed = Object.entries(data).some(
        ([key, value]) => before[key as keyof contractor_roster] !== value,
      );
      if (!changed) return privateRoster(before);
      const row = await tx.contractor_roster.update({
        where: {
          id,
          organization_id: organizationId,
          revision: dto.expectedRevision,
        },
        data: { ...data, revision: { increment: 1 } },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          organizationId,
          action: 'contractor.roster.update',
          resourceType: 'contractor_roster',
          resourceId: id,
          beforeJson: before,
          afterJson: row,
        },
        tx,
      );
      return privateRoster(row);
    });
  }
  private async project(projectId: string, user: AuthenticatedUser) {
    return this.access.getAccessibleProject(
      projectId,
      resolveProjectAccessScope(user),
    );
  }
  async options(projectId: string, user: AuthenticatedUser, cursor?: string) {
    const project = await this.project(projectId, user);
    const where = {
      organization_id: project.organization_id,
      status: 'ACTIVE',
      internal_review: 'REVIEWED',
    };
    if (
      cursor &&
      !(await this.prisma.contractor_roster.findFirst({
        where: { ...where, id: cursor },
      }))
    )
      throw new NotFoundException('Contractor option cursor not found');
    const rows = await this.prisma.contractor_roster.findMany({
      where,
      select: publicFields,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      cursor: cursor ? { id: cursor } : undefined,
      skip: cursor ? 1 : undefined,
      take: PAGE_SIZE + 1,
    });
    return {
      items: rows.slice(0, PAGE_SIZE).map(publicRoster),
      nextCursor: rows.length > PAGE_SIZE ? rows[PAGE_SIZE - 1].id : null,
    };
  }
  private plan(
    row: contractor_plans,
    contractor: PublicRoster,
    editor: boolean,
  ) {
    return {
      id: row.id,
      projectId: row.project_id,
      contractor: publicRoster(contractor),
      status: row.status,
      revision: row.revision,
      createdAt: row.created_at,
      cancelledAt: row.cancelled_at,
      ...(editor
        ? { managementNotes: row.notes, cancellationNote: row.cancel_note }
        : {}),
    };
  }
  async plans(projectId: string, user: AuthenticatedUser, cursor?: string) {
    const project = await this.project(projectId, user);
    const where = {
      project_id: projectId,
      organization_id: project.organization_id,
    };
    if (
      cursor &&
      !(await this.prisma.contractor_plans.findFirst({
        where: { ...where, id: cursor },
      }))
    )
      throw new NotFoundException('Contractor plan cursor not found');
    const [rows, editor] = await Promise.all([
      this.prisma.contractor_plans.findMany({
        where,
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        cursor: cursor ? { id: cursor } : undefined,
        skip: cursor ? 1 : undefined,
        take: PAGE_SIZE + 1,
      }),
      this.permissions.hasProjectPermission(user, projectId, [
        PERMISSIONS.PROJECT_EDIT,
      ]),
    ]);
    const items = rows.slice(0, PAGE_SIZE);
    const contractors = await this.prisma.contractor_roster.findMany({
      where: {
        organization_id: project.organization_id,
        id: { in: [...new Set(items.map((row) => row.contractor_id))] },
      },
      select: publicFields,
    });
    const byId = new Map(contractors.map((row) => [row.id, row]));
    return {
      items: items.map((row) => {
        const contractor = byId.get(row.contractor_id);
        if (!contractor)
          throw new NotFoundException('Saved contractor record is unavailable');
        return this.plan(row, contractor, editor);
      }),
      nextCursor: rows.length > PAGE_SIZE ? rows[PAGE_SIZE - 1].id : null,
    };
  }
  async createPlan(
    projectId: string,
    user: AuthenticatedUser,
    dto: CreateContractorPlanDto,
  ) {
    const project = await this.project(projectId, user);
    const hash = digest({
      contractorId: dto.contractorId,
      notes: optional(dto.notes),
    });
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`contractor-plan-request:${projectId}:${dto.requestKey}`}))::text`;
      const existing = await tx.contractor_plans.findUnique({
        where: {
          project_id_request_key: {
            project_id: projectId,
            request_key: dto.requestKey,
          },
          organization_id: project.organization_id,
        },
      });
      if (existing) {
        if (existing.input_hash !== hash || existing.created_by !== user.id)
          throw new ConflictException(
            'This contractor plan key belongs to another submission',
          );
        const contractor = await tx.contractor_roster.findFirst({
          where: {
            id: existing.contractor_id,
            organization_id: project.organization_id,
          },
          select: publicFields,
        });
        if (!contractor)
          throw new NotFoundException('Contractor record not found');
        return this.plan(existing, contractor, true);
      }
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`contractor:${dto.contractorId}`}))::text`;
      const contractor = await tx.contractor_roster.findFirst({
        where: {
          id: dto.contractorId,
          organization_id: project.organization_id,
        },
        select: publicFields,
      });
      if (!contractor)
        throw new NotFoundException('Contractor record not found');
      if (
        contractor.status !== 'ACTIVE' ||
        contractor.internal_review !== 'REVIEWED'
      )
        throw new ConflictException(
          'Only active, internally reviewed roster entries can be added to a project plan.',
        );
      if (
        await tx.contractor_plans.findFirst({
          where: {
            ...{
              organization_id: project.organization_id,
              project_id: projectId,
            },
            contractor_id: dto.contractorId,
            status: 'PLANNED',
          },
        })
      )
        throw new ConflictException(
          'This contractor already has an open plan for the project.',
        );
      const row = await tx.contractor_plans.create({
        data: {
          id: randomUUID(),
          organization_id: project.organization_id,
          project_id: projectId,
          contractor_id: dto.contractorId,
          request_key: dto.requestKey,
          input_hash: hash,
          notes: optional(dto.notes),
          created_by: user.id,
        },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          organizationId: project.organization_id,
          projectId,
          action: 'contractor.plan.create',
          resourceType: 'contractor_plans',
          resourceId: row.id,
          afterJson: row,
        },
        tx,
      );
      return this.plan(row, contractor, true);
    });
  }
  async cancelPlan(
    projectId: string,
    id: string,
    user: AuthenticatedUser,
    dto: CancelContractorPlanDto,
  ) {
    const project = await this.project(projectId, user);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`contractor-plan:${id}`}))::text`;
      const before = await tx.contractor_plans.findFirst({
        where: {
          id,
          project_id: projectId,
          organization_id: project.organization_id,
        },
      });
      if (!before) throw new NotFoundException('Contractor plan not found');
      const contractor = await tx.contractor_roster.findFirst({
        where: {
          id: before.contractor_id,
          organization_id: project.organization_id,
        },
        select: publicFields,
      });
      if (!contractor)
        throw new NotFoundException('Contractor record not found');
      if (
        before.status === 'CANCELLED' &&
        before.cancelled_by === user.id &&
        before.cancel_note === dto.note
      )
        return this.plan(before, contractor, true);
      if (
        before.status !== 'PLANNED' ||
        before.revision !== dto.expectedRevision
      )
        throw new ConflictException(
          'This plan changed. Refresh before cancelling it.',
        );
      const row = await tx.contractor_plans.update({
        where: {
          id,
          organization_id: project.organization_id,
          project_id: projectId,
          revision: dto.expectedRevision,
        },
        data: {
          status: 'CANCELLED',
          revision: { increment: 1 },
          cancelled_by: user.id,
          cancel_note: dto.note,
          cancelled_at: new Date(),
        },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          organizationId: project.organization_id,
          projectId,
          action: 'contractor.plan.cancel',
          resourceType: 'contractor_plans',
          resourceId: id,
          beforeJson: before,
          afterJson: row,
        },
        tx,
      );
      return this.plan(row, contractor, true);
    });
  }
}
