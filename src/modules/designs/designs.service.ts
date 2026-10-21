import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  Injectable,
} from '@nestjs/common';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { buildImageUrl } from '../ai-planner/planner-plan.mapper';
import { ReviewDesignRevisionDto } from './dto/review-design-revision.dto';
import { CreateDesignRevisionDto } from './dto/create-design-revision.dto';

const FREE_REVISION_LIMIT = 3;

export type DesignDocumentSource = 'catalog' | 'ai-planner';

export interface DesignDocumentDto {
  id: string;
  title: string;
  status: string;
  description: string;
  fileType: string;
  version: string;
  fileUrl: string;
  sortOrder: number;
  source: DesignDocumentSource;
  floor?: string;
  drawingType?: string;
  sessionId?: string;
  bytes?: number;
  createdAt?: string;
}

export interface DesignsResponse {
  documents: DesignDocumentDto[];
  revisions: {
    freeLimit: number;
    used: number;
    remaining: number;
  };
}

const DRAWING_TYPE_LABELS: Record<string, string> = {
  'floor-plan': 'Floor plan',
  electrical: 'Electrical layout',
  plumbing: 'Plumbing layout',
  vastu: 'Vastu plan',
  elevation: 'Elevation',
};

@Injectable()
export class DesignsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly auditLogService: AuditLogService,
  ) {}

  async getDesignsForProject(
    projectId: string,
    scope: ProjectAccessScope,
  ): Promise<DesignsResponse> {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    const [catalogRows, used, aiDocuments] = await Promise.all([
      this.prisma.design_documents.findMany({
        where: { project_id: projectId },
        orderBy: { sort_order: 'asc' },
      }),
      this.prisma.design_revisions.count({
        where: { project_id: projectId },
      }),
      this.loadAiPlannerDocuments(projectId),
    ]);

    const catalog: DesignDocumentDto[] = catalogRows.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      description: row.description,
      fileType: row.file_type,
      version: row.version,
      fileUrl: row.file_url,
      sortOrder: row.sort_order,
      source: 'catalog' as const,
    }));

    // AI drawings first so the latest studio work is visible above seed stubs.
    const documents = [
      ...aiDocuments,
      ...catalog.map((doc, index) => ({
        ...doc,
        sortOrder: aiDocuments.length + index,
      })),
    ];

    return {
      documents,
      revisions: {
        freeLimit: FREE_REVISION_LIMIT,
        used,
        remaining: Math.max(FREE_REVISION_LIMIT - used, 0),
      },
    };
  }

  async createRevision(
    projectId: string,
    scope: ProjectAccessScope,
    dto: CreateDesignRevisionDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    return this.prisma.$transaction(async (tx) => {
      // Serialize quota checks for this project so simultaneous submits cannot exceed three.
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId} FOR UPDATE`;
      const revisionId = `revision_${dto.requestKey ?? randomUUID()}`;
      if (dto.requestKey) {
        const existing = await tx.design_revisions.findUnique({
          where: { id: revisionId },
        });
        if (existing) {
          if (
            existing.project_id !== projectId ||
            existing.requested_by !== actorUserId ||
            existing.details !== dto.details.trim() ||
            existing.drawing_type !== dto.drawingType
          ) {
            throw new ConflictException(
              'This submission key was already used. Refresh before creating a new request.',
            );
          }
          return existing;
        }
      }
      const used = await tx.design_revisions.count({
        where: { project_id: projectId },
      });
      if (used >= FREE_REVISION_LIMIT) {
        throw new BadRequestException(
          'All 3 included revision requests have been used. Paid revisions are not available online.',
        );
      }
      const revision = await tx.design_revisions.create({
        data: {
          id: revisionId,
          project_id: projectId,
          drawing_type: dto.drawingType,
          details: dto.details.trim(),
          status: 'Submitted',
          created_at: new Date().toISOString(),
          requested_by: actorUserId,
        },
      });
      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'design_revision.create',
          resourceType: 'design_revisions',
          resourceId: revision.id,
          afterJson: revision,
        },
        tx,
      );
      return revision;
    });
  }

  async listRevisions(projectId: string, scope: ProjectAccessScope) {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    return this.prisma.design_revisions.findMany({
      where: { project_id: projectId },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });
  }

  async reviewRevision(
    projectId: string,
    revisionId: string,
    scope: ProjectAccessScope,
    dto: ReviewDesignRevisionDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.design_revisions.findFirst({
        where: { id: revisionId, project_id: projectId },
      });
      if (!before) throw new NotFoundException('Revision request not found');
      if (
        !['Submitted', 'In review'].includes(before.status) ||
        before.status === dto.status ||
        before.status !== dto.expectedStatus
      ) {
        throw new ConflictException(
          'This request has changed. Refresh before reviewing it.',
        );
      }
      const changed = await tx.design_revisions.updateMany({
        where: {
          id: revisionId,
          project_id: projectId,
          status: dto.expectedStatus,
        },
        data: {
          status: dto.status,
          review_note: dto.note.trim(),
          reviewed_by: actorUserId,
          reviewed_at: new Date(),
        },
      });
      if (changed.count !== 1)
        throw new ConflictException(
          'This request has changed. Refresh before reviewing it.',
        );
      const revision = await tx.design_revisions.findFirstOrThrow({
        where: { id: revisionId, project_id: projectId },
      });
      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'design_revision.review',
          resourceType: 'design_revisions',
          resourceId: revisionId,
          beforeJson: before,
          afterJson: revision,
        },
        tx,
      );
      return revision;
    });
  }

  /**
   * Latest AI planner session that has drawings, mapped into design cards.
   * Older sessions stay in the planner; Designs surfaces current studio output.
   */
  private async loadAiPlannerDocuments(
    projectId: string,
  ): Promise<DesignDocumentDto[]> {
    const sessions = await this.prisma.planner_sessions.findMany({
      where: {
        project_id: projectId,
        NOT: { preferences_json: '{}' },
      },
      orderBy: { created_at: 'desc' },
      take: 5,
      select: { id: true, created_at: true },
    });
    if (sessions.length === 0) return [];

    const sessionIds = sessions.map((s) => s.id);
    const images = await this.prisma.planner_images.findMany({
      where: { session_id: { in: sessionIds } },
      orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
    });
    if (images.length === 0) return [];

    // Prefer the newest session that actually has images.
    const counts = new Map<string, number>();
    for (const img of images) {
      counts.set(img.session_id, (counts.get(img.session_id) ?? 0) + 1);
    }
    const latestWithImages =
      sessions.find((s) => (counts.get(s.id) ?? 0) > 0) ?? null;
    if (!latestWithImages) return [];

    const sessionImages = images.filter(
      (img) => img.session_id === latestWithImages.id,
    );

    return sessionImages.map((img, index) => {
      const typeLabel =
        DRAWING_TYPE_LABELS[img.drawing_type] ?? img.drawing_type;
      return {
        id: img.id,
        title: `${typeLabel} — ${img.floor}`,
        status: 'AI Generated',
        description: `Generated in AI Studio (${typeLabel.toLowerCase()} for ${img.floor})`,
        fileType: 'png',
        version: 'AI',
        fileUrl: buildImageUrl(projectId, img.id),
        sortOrder: index,
        source: 'ai-planner' as const,
        floor: img.floor,
        drawingType: img.drawing_type,
        sessionId: img.session_id,
        bytes: img.bytes,
        createdAt: img.created_at,
      };
    });
  }
}
