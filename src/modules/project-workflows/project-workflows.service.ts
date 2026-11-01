import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PERMISSIONS,
  ROLES,
  type PermissionCode,
} from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import {
  Prisma,
  type project_consultations,
  type project_proposals,
  type estimate_versions,
  type franchise_applications,
  type franchise_reviews,
} from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { EffectiveAccessResolver } from '../../infrastructure/authorization/effective-access-resolver.service';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import {
  CreateConsultationDto,
  UpdateConsultationDto,
  CreateProposalDto,
  ProposalDecisionDto,
  WithdrawProposalDto,
  UpdateFranchiseReviewDto,
  FRANCHISE_REVIEW_STATUSES,
} from './dto/project-workflows.dto';
const PAGE = 20;
type SourceRow = Pick<
  estimate_versions,
  | 'id'
  | 'project_id'
  | 'estimate_id'
  | 'snapshot_version'
  | 'grand_total_inr'
  | 'created_at'
>;
const sourceSelect = {
  id: true,
  project_id: true,
  estimate_id: true,
  snapshot_version: true,
  grand_total_inr: true,
  created_at: true,
} satisfies Prisma.estimate_versionsSelect;

const consultationView = (row: project_consultations) => ({
  id: row.id,
  projectId: row.project_id,
  status: row.status,
  requestedAt: row.requested_at,
  scheduledAt: row.scheduled_at,
  durationMinutes: row.duration_minutes,
  timezone: row.timezone,
  mode: row.mode,
  location: row.location,
  note: row.note,
  attendance: row.attendance,
  assessment: row.assessment_json,
  revision: row.revision,
  createdBy: row.created_by,
  updatedBy: row.updated_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});
const sourceView = (row: SourceRow) => ({
  id: row.id,
  estimateId: row.estimate_id,
  snapshotVersion: row.snapshot_version,
  grandTotalInr: row.grand_total_inr,
  createdAt: row.created_at,
});
const proposalView = (row: project_proposals, snapshot: SourceRow) => ({
  id: row.id,
  projectId: row.project_id,
  groupId: row.group_id,
  version: row.version,
  estimateVersionId: row.estimate_version_id,
  title: row.title,
  scopeText: row.scope_text,
  exclusionsText: row.exclusions_text,
  status: row.status,
  decisionNote: row.decision_note,
  decidedBy: row.decided_by,
  decidedAt: row.decided_at,
  revision: row.revision,
  createdBy: row.created_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  estimate: sourceView(snapshot),
});
const franchiseView = (
  application: franchise_applications,
  review?: franchise_reviews,
) => ({
  id: application.id,
  applicationId: application.id,
  name: application.name,
  phone: application.phone,
  city: application.city,
  submittedAt: application.created_at,
  status: review?.status ?? 'NEW',
  revision: review?.revision ?? 0,
  note: review?.note ?? '',
  qualification: review?.qualification_json ?? null,
  reviewedBy: review?.reviewed_by ?? null,
  updatedAt: review?.updated_at ?? null,
});
function fingerprint(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function checkRevision(actual: number, expected: number) {
  if (actual !== expected)
    throw new ConflictException(
      'This record changed. Refresh before saving your edits.',
    );
}
@Injectable()
export class ProjectWorkflowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ProjectAccessResolver,
    private readonly audit: AuditLogService,
    private readonly effective: EffectiveAccessResolver,
  ) {}
  private async project(
    projectId: string,
    user: AuthenticatedUser,
    permission: PermissionCode | PermissionCode[],
  ) {
    const project = await this.access.getAccessibleProject(
      projectId,
      resolveProjectAccessScope(user),
    );
    for (const required of Array.isArray(permission)
      ? permission
      : [permission]) {
      if (
        !(await this.effective.hasProjectPermission(user, projectId, [
          required,
        ]))
      )
        throw new ForbiddenException(
          'The required project permission is unavailable',
        );
    }
    return project;
  }
  private assertPlatform(user: AuthenticatedUser) {
    if (!user?.isPlatformAdmin)
      throw new ForbiddenException('Requires platform admin access');
  }
  async consultations(
    projectId: string,
    user: AuthenticatedUser,
    cursor?: string,
  ) {
    const project = await this.project(
      projectId,
      user,
      PERMISSIONS.PROJECT_VIEW,
    );
    const where = {
      project_id: projectId,
      organization_id: project.organization_id,
    };
    const before = cursor
      ? await this.prisma.project_consultations.findFirst({
          where: { ...where, id: cursor },
        })
      : null;
    if (cursor && !before)
      throw new NotFoundException('Consultation cursor not found');
    const rows = await this.prisma.project_consultations.findMany({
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
      items: rows.slice(0, PAGE).map(consultationView),
      nextCursor: rows.length > PAGE ? rows[PAGE - 1].id : null,
    };
  }
  async requestConsultation(
    projectId: string,
    user: AuthenticatedUser,
    dto: CreateConsultationDto,
  ) {
    const project = await this.project(
      projectId,
      user,
      PERMISSIONS.PROJECT_VIEW,
    );
    const normalized = {
      requestedAt: dto.requestedAt
        ? new Date(dto.requestedAt).toISOString()
        : null,
      mode: dto.mode,
      location: dto.location || null,
      note: dto.note,
    };
    const hash = fingerprint(normalized);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`project-workflows:${projectId}`}))::text`;
      const existing = await tx.project_consultations.findUnique({
        where: {
          project_id_request_key: {
            project_id: projectId,
            request_key: dto.requestKey,
          },
        },
      });
      if (existing) {
        if (existing.input_hash !== hash || existing.created_by !== user.id)
          throw new ConflictException('This request key has already been used');
        return consultationView(existing);
      }
      if (
        (await tx.project_consultations.count({
          where: {
            project_id: projectId,
            organization_id: project.organization_id,
            status: { in: ['REQUESTED', 'SCHEDULED'] },
          },
        })) >= 20
      )
        throw new ConflictException(
          'Resolve existing consultation requests before adding more',
        );
      const row = await tx.project_consultations.create({
        data: {
          id: randomUUID(),
          organization_id: project.organization_id,
          project_id: projectId,
          request_key: dto.requestKey,
          input_hash: hash,
          status: 'REQUESTED',
          requested_at: normalized.requestedAt
            ? new Date(normalized.requestedAt)
            : null,
          mode: normalized.mode,
          location: normalized.location,
          note: normalized.note,
          created_by: user.id,
          updated_by: user.id,
        },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          organizationId: project.organization_id,
          projectId,
          action: 'consultation.request',
          resourceType: 'project_consultations',
          resourceId: row.id,
          afterJson: {
            status: row.status,
            mode: row.mode,
            requestedAt: row.requested_at,
          },
        },
        tx,
      );
      return consultationView(row);
    });
  }
  async updateConsultation(
    projectId: string,
    id: string,
    user: AuthenticatedUser,
    dto: UpdateConsultationDto,
  ) {
    const project = await this.project(
      projectId,
      user,
      PERMISSIONS.PROJECT_EDIT,
    );
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`project-workflows:${projectId}`}))::text`;
      const row = await tx.project_consultations.findFirst({
        where: {
          id,
          project_id: projectId,
          organization_id: project.organization_id,
        },
      });
      if (!row) throw new NotFoundException('Consultation not found');
      checkRevision(row.revision, dto.expectedRevision);
      if (!['REQUESTED', 'SCHEDULED'].includes(row.status))
        throw new ConflictException(
          'Completed or cancelled consultation records cannot be rewritten',
        );
      const allowed =
        row.status === 'REQUESTED'
          ? ['SCHEDULED', 'CANCELLED']
          : ['SCHEDULED', 'COMPLETED', 'CANCELLED'];
      if (!allowed.includes(dto.status))
        throw new ConflictException(
          'That consultation transition is unavailable',
        );
      const scheduledAt = dto.scheduledAt
        ? new Date(dto.scheduledAt)
        : row.scheduled_at;
      const duration = dto.durationMinutes ?? row.duration_minutes;
      const timezone = dto.timezone ?? row.timezone;
      try {
        new Intl.DateTimeFormat('en', { timeZone: timezone });
      } catch {
        throw new BadRequestException('Choose a valid IANA timezone');
      }
      if (dto.status === 'SCHEDULED') {
        if (!scheduledAt || !duration)
          throw new BadRequestException(
            'Scheduling requires a start time and duration',
          );
        const overlap = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM project_consultations WHERE id <> ${id} AND project_id = ${projectId} AND organization_id = ${project.organization_id} AND status = 'SCHEDULED' AND scheduled_at < ${new Date(scheduledAt.getTime() + duration * 60000)} AND scheduled_at + duration_minutes * interval '1 minute' > ${scheduledAt} LIMIT 1`;
        if (overlap.length)
          throw new ConflictException(
            'Another consultation for this project overlaps this time',
          );
      }
      if (dto.status === 'COMPLETED' && !dto.attendance)
        throw new BadRequestException(
          'Explicitly record attendance, including Not recorded if unknown',
        );
      if (dto.status !== 'COMPLETED' && (dto.attendance || dto.assessment))
        throw new BadRequestException(
          'Attendance and site assessment belong to a completed staff record',
        );
      const changed = await tx.project_consultations.update({
        where: {
          id,
          project_id: projectId,
          organization_id: project.organization_id,
          revision: dto.expectedRevision,
        },
        data: {
          status: dto.status,
          scheduled_at: scheduledAt,
          duration_minutes: duration,
          timezone,
          mode: dto.mode ?? row.mode,
          location: dto.location ?? row.location,
          note: dto.note,
          attendance: dto.status === 'COMPLETED' ? dto.attendance : null,
          ...(dto.assessment
            ? {
                assessment_json: JSON.parse(
                  JSON.stringify(dto.assessment),
                ) as Prisma.InputJsonValue,
              }
            : {}),
          revision: { increment: 1 },
          updated_by: user.id,
        },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          organizationId: project.organization_id,
          projectId,
          action: 'consultation.record',
          resourceType: 'project_consultations',
          resourceId: id,
          beforeJson: { status: row.status, revision: row.revision },
          afterJson: {
            status: changed.status,
            revision: changed.revision,
            scheduledAt: changed.scheduled_at,
            attendance: changed.attendance,
          },
        },
        tx,
      );
      return consultationView(changed);
    });
  }
  private async currentSource(
    tx: Prisma.TransactionClient,
    projectId: string,
    id: string,
  ) {
    const source = await tx.estimate_versions.findFirst({
      select: sourceSelect,
      where: { id, project_id: projectId },
    });
    if (!source) throw new NotFoundException('Estimate snapshot not found');
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`estimate:${source.estimate_id}`}))::text`;
    const estimate = await tx.estimates.findFirst({
      where: {
        id: source.estimate_id,
        project_id: projectId,
        estimate_level: 'VERIFIED',
        status: { in: ['PUBLISHED', 'USER_APPROVED'] },
        published_at: { not: null },
      },
    });
    if (!estimate)
      throw new ConflictException(
        'Publish a verified estimate before using its snapshot in a proposal',
      );
    const latest = await tx.estimate_versions.findFirst({
      where: { estimate_id: source.estimate_id, project_id: projectId },
      orderBy: { snapshot_version: 'desc' },
    });
    if (latest?.id !== id)
      throw new ConflictException(
        'Use the latest verified estimate snapshot; this proposal source is stale',
      );
    return source;
  }
  async proposalSources(
    projectId: string,
    user: AuthenticatedUser,
    cursor?: string,
  ) {
    await this.project(projectId, user, [
      PERMISSIONS.PROJECT_EDIT,
      PERMISSIONS.BOQ_CREATE_ESTIMATE,
    ]);
    const before = cursor
      ? await this.prisma.estimate_versions.findFirst({
          select: sourceSelect,
          where: { id: cursor, project_id: projectId },
        })
      : null;
    if (cursor && !before)
      throw new NotFoundException('Estimate snapshot cursor not found');
    // NOT EXISTS limits the result to the latest snapshot of each eligible estimate.
    const rows = await this.prisma.$queryRaw<
      SourceRow[]
    >`SELECT v.id,v.project_id,v.estimate_id,v.snapshot_version,v.grand_total_inr,v.created_at FROM estimate_versions v JOIN estimates e ON e.id=v.estimate_id AND e.project_id=v.project_id WHERE v.project_id=${projectId} AND e.estimate_level='VERIFIED' AND e.status IN ('PUBLISHED','USER_APPROVED') AND e.published_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM estimate_versions newer WHERE newer.estimate_id=v.estimate_id AND newer.snapshot_version>v.snapshot_version) AND (${before === null} OR v.created_at<${before?.created_at ?? new Date(0)} OR (v.created_at=${before?.created_at ?? new Date(0)} AND v.id<${before?.id ?? ''})) ORDER BY v.created_at DESC,v.id DESC LIMIT ${PAGE + 1}`;
    return {
      items: rows.slice(0, PAGE).map(sourceView),
      nextCursor: rows.length > PAGE ? rows[PAGE - 1].id : null,
    };
  }
  async proposals(projectId: string, user: AuthenticatedUser, cursor?: string) {
    const project = await this.project(projectId, user, PERMISSIONS.BOQ_VIEW);
    const staff =
      (await this.effective.hasProjectPermission(user, projectId, [
        PERMISSIONS.PROJECT_EDIT,
      ])) &&
      (await this.effective.hasProjectPermission(user, projectId, [
        PERMISSIONS.BOQ_CREATE_ESTIMATE,
      ]));
    const where = {
      project_id: projectId,
      organization_id: project.organization_id,
      ...(!staff ? { status: { notIn: ['DRAFT', 'WITHDRAWN'] } } : {}),
    };
    const before = cursor
      ? await this.prisma.project_proposals.findFirst({
          where: { ...where, id: cursor },
        })
      : null;
    if (cursor && !before)
      throw new NotFoundException('Proposal cursor not found');
    const rows = await this.prisma.project_proposals.findMany({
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
    const snapshots = await this.prisma.estimate_versions.findMany({
      select: sourceSelect,
      where: {
        project_id: projectId,
        id: { in: rows.slice(0, PAGE).map((row) => row.estimate_version_id) },
      },
    });
    return {
      items: rows.slice(0, PAGE).map((row) => {
        const source = snapshots.find(
          (value) => value.id === row.estimate_version_id,
        );
        if (!source)
          throw new ConflictException('The proposal snapshot is unavailable');
        return proposalView(row, source);
      }),
      nextCursor: rows.length > PAGE ? rows[PAGE - 1].id : null,
    };
  }
  async createProposal(
    projectId: string,
    user: AuthenticatedUser,
    dto: CreateProposalDto,
  ) {
    const project = await this.project(projectId, user, [
      PERMISSIONS.PROJECT_EDIT,
      PERMISSIONS.BOQ_CREATE_ESTIMATE,
    ]);
    const hash = fingerprint({
      estimateVersionId: dto.estimateVersionId,
      title: dto.title,
      scopeText: dto.scopeText,
      exclusionsText: dto.exclusionsText,
      supersedesId: dto.supersedesId ?? null,
    });
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`project-workflows:${projectId}`}))::text`;
      const prior = await tx.project_proposals.findUnique({
        where: {
          project_id_request_key: {
            project_id: projectId,
            request_key: dto.requestKey,
          },
        },
      });
      if (prior) {
        if (prior.input_hash !== hash || prior.created_by !== user.id)
          throw new ConflictException(
            'This proposal request key has already been used',
          );
        const saved = await tx.estimate_versions.findFirstOrThrow({
          select: sourceSelect,
          where: { id: prior.estimate_version_id, project_id: projectId },
        });
        return proposalView(prior, saved);
      }
      const source = await this.currentSource(
        tx,
        projectId,
        dto.estimateVersionId,
      );
      const id = randomUUID();
      let groupId: string = id;
      let version = 1;
      if (dto.supersedesId) {
        const previous = await tx.project_proposals.findFirst({
          where: {
            id: dto.supersedesId,
            project_id: projectId,
            organization_id: project.organization_id,
          },
        });
        if (!previous)
          throw new NotFoundException('Previous proposal not found');
        const latest = await tx.project_proposals.findFirst({
          where: {
            group_id: previous.group_id,
            project_id: projectId,
            organization_id: project.organization_id,
          },
          orderBy: { version: 'desc' },
        });
        if (
          latest?.id !== previous.id ||
          !['CHANGES_REQUESTED', 'DEFERRED', 'WITHDRAWN'].includes(
            previous.status,
          )
        )
          throw new ConflictException(
            'Only the latest declined/deferred/withdrawn version can be superseded',
          );
        groupId = previous.group_id;
        version = previous.version + 1;
      }
      const row = await tx.project_proposals.create({
        data: {
          id,
          organization_id: project.organization_id,
          project_id: projectId,
          group_id: groupId,
          version,
          estimate_version_id: source.id,
          request_key: dto.requestKey,
          input_hash: hash,
          title: dto.title,
          scope_text: dto.scopeText,
          exclusions_text: dto.exclusionsText,
          created_by: user.id,
        },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          organizationId: project.organization_id,
          projectId,
          action: 'proposal.create',
          resourceType: 'project_proposals',
          resourceId: id,
          afterJson: { version, estimateVersionId: source.id },
        },
        tx,
      );
      return proposalView(row, source);
    });
  }
  private async proposalTransition(
    projectId: string,
    id: string,
    user: AuthenticatedUser,
    expectedRevision: number,
    target: string,
    note?: string,
    ownerDecision = false,
  ) {
    const project = await this.project(
      projectId,
      user,
      ownerDecision
        ? PERMISSIONS.ESTIMATE_APPROVE
        : [PERMISSIONS.PROJECT_EDIT, PERMISSIONS.BOQ_CREATE_ESTIMATE],
    );
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`project-workflows:${projectId}`}))::text`;
      if (
        ownerDecision &&
        !(await tx.user_project_roles.findFirst({
          where: {
            project_id: projectId,
            user_id: user.id,
            role_id: ROLES.CLIENT_HOMEOWNER,
            revoked_at: null,
          },
        }))
      )
        throw new ForbiddenException(
          'Only an assigned homeowner can record this scope decision',
        );
      const row = await tx.project_proposals.findFirst({
        where: {
          id,
          project_id: projectId,
          organization_id: project.organization_id,
        },
      });
      if (!row) throw new NotFoundException('Proposal not found');
      checkRevision(row.revision, expectedRevision);
      const latest = await tx.project_proposals.findFirst({
        where: {
          project_id: projectId,
          organization_id: project.organization_id,
          group_id: row.group_id,
        },
        orderBy: { version: 'desc' },
      });
      if (latest?.id !== id)
        throw new ConflictException('A newer proposal version exists');
      const allowed =
        target === 'PUBLISHED'
          ? row.status === 'DRAFT'
          : target === 'WITHDRAWN'
            ? ['DRAFT', 'PUBLISHED'].includes(row.status)
            : row.status === 'PUBLISHED';
      if (!allowed)
        throw new ConflictException('That proposal transition is unavailable');
      const source =
        target === 'WITHDRAWN'
          ? await tx.estimate_versions.findFirstOrThrow({
              select: sourceSelect,
              where: { id: row.estimate_version_id, project_id: projectId },
            })
          : await this.currentSource(tx, projectId, row.estimate_version_id);
      const changed = await tx.project_proposals.update({
        where: {
          id,
          project_id: projectId,
          organization_id: project.organization_id,
          revision: expectedRevision,
        },
        data: {
          status: target,
          decision_note: note ?? null,
          decided_by: target === 'PUBLISHED' ? null : user.id,
          decided_at: target === 'PUBLISHED' ? null : new Date(),
          revision: { increment: 1 },
        },
      });
      await this.audit.record(
        {
          actorUserId: user.id,
          organizationId: project.organization_id,
          projectId,
          action: ownerDecision
            ? 'proposal.scope_decision'
            : target === 'WITHDRAWN'
              ? 'proposal.withdraw'
              : 'proposal.publish',
          resourceType: 'project_proposals',
          resourceId: id,
          beforeJson: { status: row.status, revision: row.revision },
          afterJson: {
            status: target,
            revision: changed.revision,
            estimateVersionId: source.id,
            legalContract: false,
            externalDelivery: false,
          },
        },
        tx,
      );
      return proposalView(changed, source);
    });
  }
  publishProposal(
    projectId: string,
    id: string,
    user: AuthenticatedUser,
    revision: number,
  ) {
    return this.proposalTransition(projectId, id, user, revision, 'PUBLISHED');
  }
  decideProposal(
    projectId: string,
    id: string,
    user: AuthenticatedUser,
    dto: ProposalDecisionDto,
  ) {
    return this.proposalTransition(
      projectId,
      id,
      user,
      dto.expectedRevision,
      dto.status,
      dto.note,
      true,
    );
  }
  withdrawProposal(
    projectId: string,
    id: string,
    user: AuthenticatedUser,
    dto: WithdrawProposalDto,
  ) {
    return this.proposalTransition(
      projectId,
      id,
      user,
      dto.expectedRevision,
      'WITHDRAWN',
      dto.note,
    );
  }
  async franchiseReviews(user: AuthenticatedUser, cursor?: string) {
    this.assertPlatform(user);
    const before = cursor
      ? await this.prisma.franchise_applications.findUnique({
          where: { id: cursor },
        })
      : null;
    if (cursor && !before)
      throw new NotFoundException('Application cursor not found');
    const applications = await this.prisma.franchise_applications.findMany({
      where: {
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
    const reviews = await this.prisma.franchise_reviews.findMany({
      where: {
        application_id: {
          in: applications.slice(0, PAGE).map((value) => value.id),
        },
      },
    });
    return {
      items: applications.slice(0, PAGE).map((value) =>
        franchiseView(
          value,
          reviews.find((review) => review.application_id === value.id),
        ),
      ),
      nextCursor: applications.length > PAGE ? applications[PAGE - 1].id : null,
    };
  }
  async franchiseFunnel(user: AuthenticatedUser) {
    this.assertPlatform(user);
    return this.prisma.$transaction(
      async (tx) => {
        const total = await tx.franchise_applications.count();
        const groups = await tx.franchise_reviews.groupBy({
          by: ['status'],
          _count: { _all: true },
        });
        const statuses = Object.fromEntries(
          FRANCHISE_REVIEW_STATUSES.map((status) => [status, 0]),
        ) as Record<(typeof FRANCHISE_REVIEW_STATUSES)[number], number>;
        let reviewed = 0;
        for (const row of groups) {
          reviewed += row._count._all;
          if (row.status in statuses)
            statuses[row.status as keyof typeof statuses] = row._count._all;
        }
        statuses.NEW += total - reviewed;
        return { total, statuses };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async reviewFranchise(
    id: string,
    user: AuthenticatedUser,
    dto: UpdateFranchiseReviewDto,
  ) {
    this.assertPlatform(user);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`franchise-review:${id}`}))::text`;
      const application = await tx.franchise_applications.findUnique({
        where: { id },
      });
      if (!application)
        throw new NotFoundException('Franchise application not found');
      const before = await tx.franchise_reviews.findUnique({
        where: { application_id: id },
      });
      checkRevision(before?.revision ?? 0, dto.expectedRevision);
      const data = {
        status: dto.status,
        note: dto.note,
        reviewed_by: user.id,
        ...(dto.qualification
          ? {
              qualification_json: JSON.parse(
                JSON.stringify(dto.qualification),
              ) as Prisma.InputJsonValue,
            }
          : {}),
      };
      const row = before
        ? await tx.franchise_reviews.update({
            where: { id: before.id, revision: dto.expectedRevision },
            data: { ...data, revision: { increment: 1 } },
          })
        : await tx.franchise_reviews.create({
            data: {
              id: randomUUID(),
              application_id: id,
              revision: 1,
              ...data,
            },
          });
      await this.audit.record(
        {
          actorUserId: user.id,
          action: 'franchise.internal_review',
          resourceType: 'franchise_reviews',
          resourceId: row.id,
          beforeJson: {
            status: before?.status ?? 'NEW',
            revision: before?.revision ?? 0,
            note: before?.note ?? '',
            qualification: before?.qualification_json ?? null,
          },
          afterJson: {
            status: row.status,
            revision: row.revision,
            note: row.note,
            qualification: row.qualification_json,
            qualificationVerified: false,
            crmSalesStatus: false,
            externalDelivery: false,
          },
        },
        tx,
      );
      return franchiseView(application, row);
    });
  }
  async franchiseHistory(id: string, user: AuthenticatedUser, cursor?: string) {
    this.assertPlatform(user);
    const application = await this.prisma.franchise_applications.findUnique({
      where: { id },
    });
    if (!application)
      throw new NotFoundException('Franchise application not found');
    const review = await this.prisma.franchise_reviews.findUnique({
      where: { application_id: id },
    });
    const where = {
      resource_type: 'franchise_reviews',
      resource_id: review?.id ?? 'no-review',
    };
    const before = cursor
      ? await this.prisma.audit_logs.findFirst({
          where: { ...where, id: cursor },
        })
      : null;
    if (cursor && !before)
      throw new NotFoundException('Review history cursor not found');
    const rows = await this.prisma.audit_logs.findMany({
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
      select: {
        id: true,
        action: true,
        actor_user_id: true,
        created_at: true,
        before_json: true,
        after_json: true,
      },
    });
    return {
      items: rows.slice(0, PAGE).map((row) => ({
        id: row.id,
        action: row.action,
        actorUserId: row.actor_user_id,
        createdAt: row.created_at,
        before: row.before_json,
        after: row.after_json,
      })),
      nextCursor: rows.length > PAGE ? rows[PAGE - 1].id : null,
    };
  }
}
