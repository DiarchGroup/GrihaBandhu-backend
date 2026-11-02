import { privacySafeSignal } from '../../infrastructure/diagnostics/diagnostics';
import type { PlannerJobContext } from './planner-jobs.service';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AI_PROVIDER } from '../../infrastructure/ai/ai-provider.interface';
import type {
  AiProvider,
  DrawingType,
  FloorPlanImage,
  PlannerChatHistoryEntry,
  PlannerGenerateResult,
} from '../../infrastructure/ai/ai-provider.interface';
import { isOverlayDrawingType } from '../../infrastructure/ai/floor-plan-prompt';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { OBJECT_STORAGE } from '../../infrastructure/storage/object-storage.interface';
import type { ObjectStorage } from '../../infrastructure/storage/object-storage.interface';
import { ListPlannerSessionsDto } from './dto/list-planner-sessions.dto';
import { PlannerChatDto } from './dto/planner-chat.dto';
import { PlannerPreferencesDto } from './dto/planner-preferences.dto';
import {
  toPersistablePlan,
  toPlannerDrawings,
  toPlannerPlan,
  safeParseJson,
} from './planner-plan.mapper';
import { buildFeasibility } from './planner-feasibility';
import type {
  PlannerChatResponse,
  PlannerDrawing,
  PlannerFeasibility,
  PlannerGenerateResponse,
  PlannerSessionDetail,
  PlannerSessionListResponse,
} from './planner-response.types';
import { CreatePlannerDrawingDto } from './dto/create-planner-drawing.dto';

const CONTENT_TYPE_PNG = 'image/png';

// Which drawing types are edits of an existing floor plan rather than fresh
// renders. Elevation counts as an overlay type in the prompt module but is drawn
// from text — it is the façade, not the floor — so it needs no base.
function needsBasePlan(type: DrawingType): boolean {
  return isOverlayDrawingType(type) && type !== 'elevation';
}

const MESSAGE_HISTORY_LIMIT = 8;
// Chat threads are short and the model only ever sees the last 8 messages, so a
// separately paginated messages endpoint is unjustified.
const SESSION_DETAIL_MESSAGE_LIMIT = 200;

interface StagedDrawing {
  id: string;
  storageKey: string;
  floor: string;
  drawingType: string;
  bytes: number;
  sortOrder: number;
}

export interface PlannerImageFile {
  stream: Readable;
  contentType: string;
  bytes: number;
  filename: string;
}

@Injectable()
export class AiPlannerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly auditLog: AuditLogService,
    @Inject(AI_PROVIDER) private readonly aiProvider: AiProvider,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async chat(
    projectId: string,
    scope: ProjectAccessScope,
    dto: PlannerChatDto,
  ): Promise<PlannerChatResponse> {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    // Without this check a caller could append messages to another tenant's
    // session, which the session-detail endpoint then reads back to them.
    const sessionId = dto.sessionId
      ? await this.assertSessionInProject(dto.sessionId, projectId)
      : await this.createSession(
          projectId,
          {},
          {
            summary: 'Ad-hoc planner chat',
          },
        );

    await this.saveMessage(sessionId, 'user', dto.message);
    const history = await this.getRecentMessages(sessionId);
    const reply = await this.aiProvider.chat(dto.message, history);
    await this.saveMessage(sessionId, 'bot', reply);

    return { sessionId, reply };
  }

  async generate(
    projectId: string,
    scope: ProjectAccessScope,
    dto: PlannerPreferencesDto,
    actorUserId?: string,
    job?: PlannerJobContext,
  ): Promise<PlannerGenerateResponse> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    if (dto.sessionId) {
      await this.assertSessionInProject(dto.sessionId, projectId);
      if (!job)
        await this.assertNoDurableWork(this.prisma, projectId, dto.sessionId);
    }

    // keepFloors is a one-off instruction for this request, not a preference:
    // persisting it would make a later full regenerate look like a revision.
    const { keepFloors = [], ...preferences } = dto;

    // preferences carries an extra sessionId key that PlannerPreferences does
    // not declare; the provider's normalize() never reads it, so it is inert.
    const result = await this.aiProvider.generatePlan(preferences);

    const sessionId = dto.sessionId ?? `planner_${randomUUID()}`;
    const staged = await this.writeDrawings(
      projectId,
      sessionId,
      result.floorPlans,
    );

    let supersededKeys: string[] = [];
    try {
      supersededKeys = dto.sessionId
        ? await this.currentStorageKeys(sessionId, keepFloors)
        : [];
      await this.persistSession(
        projectId,
        sessionId,
        preferences,
        result,
        staged,
        keepFloors,
        job,
      );
    } catch (error) {
      await this.cleanupUnpublished(staged);
      throw error;
    }
    await this.saveMessage(sessionId, 'bot', result.summary);

    // Only after the transaction commits: a file removed before a rollback
    // would be unrecoverable, whereas an orphan file after a commit is inert.
    await this.removeQuietly(
      supersededKeys.filter(
        (key) => !staged.some((drawing) => drawing.storageKey === key),
      ),
    );

    await this.auditLog.record({
      actorUserId,
      organizationId: project.organization_id ?? undefined,
      projectId,
      action: 'ai_planner.generate',
      resourceType: 'planner_sessions',
      resourceId: sessionId,
      afterJson: {
        drawingCount: staged.length,
        bytes: staged.reduce((total, drawing) => total + drawing.bytes, 0),
        // Always floor plans now; overlays are audited by ai_planner.add_drawing.
        drawingTypes: ['floor-plan'],
      },
    });

    return {
      sessionId,
      result: {
        ...toPersistablePlan(result),
        floorPlans: toPlannerDrawings(
          projectId,
          staged.map((drawing) => ({
            id: drawing.id,
            floor: drawing.floor,
            drawing_type: drawing.drawingType,
            content_type: CONTENT_TYPE_PNG,
            bytes: drawing.bytes,
          })),
        ),
      },
    };
  }

  // Renders ONE drawing for ONE floor of an existing session, on demand. This is
  // the other half of generate(): the planner produces floor plans, and the
  // Designs page calls this to add an electrical/plumbing/vastu overlay — or to
  // redraw a floor plan — one image at a time, so no request ever waits on the
  // whole matrix.
  async addDrawing(
    projectId: string,
    scope: ProjectAccessScope,
    dto: CreatePlannerDrawingDto,
    actorUserId?: string,
    job?: PlannerJobContext,
  ): Promise<PlannerDrawing> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );
    await this.assertSessionInProject(dto.sessionId, projectId);
    if (!job)
      await this.assertNoDurableWork(this.prisma, projectId, dto.sessionId);

    const session = await this.prisma.planner_sessions.findFirst({
      where: { id: dto.sessionId },
      select: { preferences_json: true },
    });
    // '{}' is how this codebase marks an ad-hoc chat session — DesignsService
    // .loadAiPlannerDocuments draws the same line with NOT preferences_json '{}'.
    // Testing object-ness is not enough: '{}' parses to a perfectly good object,
    // and resolveSpec would then reach parseFacing(undefined) and 500.
    const raw = session?.preferences_json ?? '{}';
    const preferences = raw === '{}' ? null : safeParseJson(raw);
    if (!preferences || typeof preferences !== 'object') {
      throw new BadRequestException(
        'This session has no saved plan to draw from. Generate a plan first.',
      );
    }

    // Overlays edit the floor's existing plan; without one there are no walls to
    // trace, and a text-only render would disagree with the plan the customer
    // approved. Floor plans and elevations draw from text and need no base.
    const base = needsBasePlan(dto.drawingType)
      ? await this.loadBasePlan(dto.sessionId, dto.floor)
      : null;

    let imageBase64: string;
    try {
      imageBase64 = await this.aiProvider.generateDrawing(
        preferences as PlannerPreferencesDto,
        dto.floor,
        dto.drawingType,
        base,
      );
    } catch {
      privacySafeSignal('planner_provider_failure', {
        operation: 'drawing',
        reason: 'provider_unavailable',
      });
      throw new ServiceUnavailableException(
        'Could not render that drawing. Please try again.',
      );
    }

    return this.replaceDrawing(projectId, dto, imageBase64, {
      actorUserId,
      organizationId: project.organization_id ?? undefined,
      job,
    });
  }

  // Reads the floor's stored floor-plan PNG back as base64 so an overlay can be
  // edited from the real drawing rather than redrawn from the prompt.
  private async loadBasePlan(
    sessionId: string,
    floor: string,
  ): Promise<string> {
    const row = await this.prisma.planner_images.findFirst({
      where: { session_id: sessionId, floor, drawing_type: 'floor-plan' },
      select: { storage_key: true },
    });
    if (!row) {
      throw new BadRequestException(
        `Generate the floor plan for ${floor} before adding other drawings.`,
      );
    }

    try {
      const stream = await this.storage.openRead(row.storage_key);
      return (await buffer(stream)).toString('base64');
    } catch {
      privacySafeSignal('planner_storage_failure', {
        operation: 'drawing_read',
        reason: 'artifact_unavailable',
      });
      throw new ServiceUnavailableException(
        `The stored floor plan for ${floor} could not be read. Regenerate it and try again.`,
      );
    }
  }

  // Writes the new drawing and swaps it in for any existing one of the same
  // (floor, drawing type). File before row, as in writeDrawings, and the old file
  // is dropped only after the row swap commits — an orphan file is inert, a row
  // pointing at deleted bytes is a broken tile.
  private async replaceDrawing(
    projectId: string,
    dto: CreatePlannerDrawingDto,
    imageBase64: string,
    actor: {
      actorUserId?: string;
      organizationId?: string;
      job?: PlannerJobContext;
    },
  ): Promise<PlannerDrawing> {
    let existing: {
      id: string;
      storage_key: string;
      sort_order: number;
    } | null = null;

    const id = `plimg_${randomUUID()}`;
    const storageKey = `planner/${projectId}/${dto.sessionId}/${id}.png`;

    let bytes: number;
    try {
      ({ bytes } = await this.storage.put(
        storageKey,
        Buffer.from(imageBase64, 'base64'),
      ));
    } catch {
      privacySafeSignal('planner_storage_failure', {
        operation: 'drawing_write',
        reason: 'storage_unavailable',
      });
      throw new ServiceUnavailableException(
        'Could not store the generated drawing. Please try again.',
      );
    }

    const createdAt = new Date().toISOString();
    try {
      existing = await this.prisma.$transaction(async (tx) => {
        await this.assertMutationFence(tx, projectId, dto.sessionId, actor.job);
        const previous = await tx.planner_images.findFirst({
          where: {
            session_id: dto.sessionId,
            floor: dto.floor,
            drawing_type: dto.drawingType,
          },
          select: { id: true, storage_key: true, sort_order: true },
        });
        if (previous) {
          await tx.planner_images.delete({ where: { id: previous.id } });
        }
        await tx.planner_images.create({
          data: {
            id,
            session_id: dto.sessionId,
            ...(actor.job ? { job_id: actor.job.id } : {}),
            floor: dto.floor,
            drawing_type: dto.drawingType,
            storage_key: storageKey,
            content_type: CONTENT_TYPE_PNG,
            bytes,
            created_at: createdAt,
            sort_order: previous?.sort_order ?? (await this.nextSortOrder(dto)),
          },
        });
        return previous;
      });
    } catch (error) {
      await this.cleanupUnpublished([{ id, storageKey }]);
      throw error;
    }

    if (existing) await this.removeQuietly([existing.storage_key]);

    await this.auditLog.record({
      actorUserId: actor.actorUserId,
      organizationId: actor.organizationId,
      projectId,
      action: 'ai_planner.add_drawing',
      resourceType: 'planner_images',
      resourceId: id,
      afterJson: {
        sessionId: dto.sessionId,
        floor: dto.floor,
        drawingType: dto.drawingType,
        bytes,
        replaced: existing?.id ?? null,
      },
    });

    return toPlannerDrawings(projectId, [
      {
        id,
        floor: dto.floor,
        drawing_type: dto.drawingType,
        content_type: CONTENT_TYPE_PNG,
        bytes,
      },
    ])[0];
  }

  // Appends after the session's current drawings. Gaps and ties are fine — the
  // ordering only has to be stable enough that the gallery does not reshuffle.
  private async nextSortOrder(dto: CreatePlannerDrawingDto): Promise<number> {
    const last = await this.prisma.planner_images.findFirst({
      where: { session_id: dto.sessionId },
      orderBy: { sort_order: 'desc' },
      select: { sort_order: true },
    });
    return (last?.sort_order ?? -1) + 1;
  }

  async listSessions(
    projectId: string,
    scope: ProjectAccessScope,
    query: ListPlannerSessionsDto,
  ): Promise<PlannerSessionListResponse> {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;

    const [rows, total] = await Promise.all([
      this.prisma.planner_sessions.findMany({
        where: { project_id: projectId },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: offset,
        select: {
          id: true,
          created_at: true,
          preferences_json: true,
          result_json: true,
        },
      }),
      this.prisma.planner_sessions.count({ where: { project_id: projectId } }),
    ]);

    const ids = rows.map((row) => row.id);
    // Two groupBy calls scoped to this page instead of a count per session.
    const [imageCounts, messageCounts] = await Promise.all([
      this.prisma.planner_images.groupBy({
        by: ['session_id'],
        where: { session_id: { in: ids } },
        _count: { _all: true },
      }),
      this.prisma.planner_messages.groupBy({
        by: ['session_id'],
        where: { session_id: { in: ids } },
        _count: { _all: true },
      }),
    ]);

    const drawingCounts = toCountMap(imageCounts);
    const messageTotals = toCountMap(messageCounts);

    return {
      sessions: rows.map((row) => ({
        id: row.id,
        createdAt: row.created_at,
        summary: readSummary(row.result_json),
        // How chat() already marks an ad-hoc session, rather than a new column.
        hasPlan: row.preferences_json !== '{}',
        drawingCount: drawingCounts.get(row.id) ?? 0,
        messageCount: messageTotals.get(row.id) ?? 0,
      })),
      total,
      limit,
      offset,
    };
  }

  async getSession(
    projectId: string,
    sessionId: string,
    scope: ProjectAccessScope,
  ): Promise<PlannerSessionDetail> {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    const session = await this.prisma.planner_sessions.findFirst({
      where: { id: sessionId, project_id: projectId },
    });
    if (!session) {
      throw new NotFoundException(
        `Planner session with id ${sessionId} not found`,
      );
    }

    const [images, messages] = await Promise.all([
      this.prisma.planner_images.findMany({
        where: { session_id: sessionId },
        orderBy: { sort_order: 'asc' },
        select: {
          id: true,
          floor: true,
          drawing_type: true,
          content_type: true,
          bytes: true,
        },
      }),
      this.prisma.planner_messages.findMany({
        where: { session_id: sessionId },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: SESSION_DETAIL_MESSAGE_LIMIT + 1,
      }),
    ]);

    return {
      id: session.id,
      projectId: session.project_id,
      createdAt: session.created_at,
      preferences: safeParseJson(session.preferences_json),
      plan: toPlannerPlan(projectId, session.result_json, images),
      messageWindow: {
        limit: SESSION_DETAIL_MESSAGE_LIMIT,
        hasEarlier: messages.length > SESSION_DETAIL_MESSAGE_LIMIT,
      },
      messages: messages
        .slice(0, SESSION_DETAIL_MESSAGE_LIMIT)
        .reverse()
        .map((row) => ({
          id: row.id,
          sender: row.sender === 'user' ? 'user' : 'bot',
          message: row.message,
          createdAt: row.created_at,
        })),
    };
  }

  // Resolves an image id to its bytes. Every miss — unknown id, an image whose
  // session belongs to a different project, a project outside the caller's
  // scope — is a 404, so image ids are not enumerable and existence is never
  // disclosed.
  async openImage(
    projectId: string,
    imageId: string,
    scope: ProjectAccessScope,
  ): Promise<PlannerImageFile> {
    const image = await this.prisma.planner_images.findFirst({
      where: { id: imageId },
      select: {
        id: true,
        storage_key: true,
        content_type: true,
        bytes: true,
        floor: true,
        drawing_type: true,
        planner_sessions: { select: { project_id: true } },
      },
    });

    if (!image || image.planner_sessions.project_id !== projectId) {
      throw new NotFoundException(`Drawing with id ${imageId} not found`);
    }

    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    let stream: Readable;
    try {
      stream = await this.storage.openRead(image.storage_key);
    } catch (error) {
      // A row without its file means storage was wiped under us (e.g. a
      // container replaced without a volume). The client gets a plain 404;
      // this log is how an operator learns the two are out of sync.
      privacySafeSignal('planner_storage_failure', {
        operation: 'drawing_read',
        reason: 'artifact_unavailable',
      });
      throw error;
    }

    return {
      stream,
      contentType: image.content_type,
      bytes: image.bytes,
      filename: toFilename(image.floor, image.drawing_type),
    };
  }

  // Writes every drawing before any row is written, so the only reachable
  // inconsistency is files-without-rows (invisible, reclaimable) rather than
  // rows-without-files (a broken tile in the UI). Do not invert this.
  private async writeDrawings(
    projectId: string,
    sessionId: string,
    drawings: FloorPlanImage[],
  ): Promise<StagedDrawing[]> {
    const staged: StagedDrawing[] = [];

    try {
      for (const [index, drawing] of drawings.entries()) {
        const id = `plimg_${randomUUID()}`;
        const storageKey = `planner/${projectId}/${sessionId}/${id}.png`;
        const { bytes } = await this.storage.put(
          storageKey,
          Buffer.from(drawing.imageBase64, 'base64'),
        );
        staged.push({
          id,
          storageKey,
          floor: drawing.floor,
          drawingType: drawing.drawingType,
          bytes,
          sortOrder: index,
        });
      }
    } catch {
      privacySafeSignal('planner_storage_failure', {
        operation: 'plan_write',
        reason: 'storage_unavailable',
      });
      await this.removeQuietly(staged.map((drawing) => drawing.storageKey));
      throw new ServiceUnavailableException(
        'Could not store the generated drawings. Please try again.',
      );
    }

    return staged;
  }

  private async persistSession(
    projectId: string,
    sessionId: string,
    preferences: PlannerPreferencesDto,
    result: PlannerGenerateResult,
    staged: StagedDrawing[],
    keepFloors: string[] = [],
    job?: PlannerJobContext,
  ): Promise<void> {
    const preferencesJson = JSON.stringify(preferences);
    // Text fields only — planner_images is the source of truth for drawings.
    const resultJson = JSON.stringify(toPersistablePlan(result));
    const createdAt = new Date().toISOString();

    const imageRows = staged.map((drawing) => ({
      id: drawing.id,
      session_id: sessionId,
      floor: drawing.floor,
      drawing_type: drawing.drawingType,
      storage_key: drawing.storageKey,
      content_type: CONTENT_TYPE_PNG,
      bytes: drawing.bytes,
      created_at: createdAt,
      sort_order: drawing.sortOrder,
    }));

    await this.prisma.$transaction(async (tx) => {
      await this.assertMutationFence(tx, projectId, sessionId, job);
      await tx.planner_sessions.upsert({
        where: { id: sessionId },
        update: {
          preferences_json: preferencesJson,
          result_json: resultJson,
          last_job_id: job?.id ?? null,
        },
        create: {
          id: sessionId,
          project_id: projectId,
          preferences_json: preferencesJson,
          result_json: resultJson,
          last_job_id: job?.id ?? null,
          created_at: createdAt,
        },
      });

      // Regenerating replaces the session's plan in place: one session is one
      // thread with one current plan, which is what "reload a session" means.
      // Two plans side by side means omitting sessionId to get a new session.
      // A floor-wise revision names the floors it did not touch; their drawings
      // (overlays included) are still true to the plan, so they stay.
      await tx.planner_images.deleteMany({
        where: { session_id: sessionId, floor: { notIn: keepFloors } },
      });
      if (imageRows.length > 0) {
        await tx.planner_images.createMany({ data: imageRows });
      }
    });
  }

  private async assertNoDurableWork(
    client: Pick<PrismaService, 'planner_jobs'>,
    projectId: string,
    sessionId: string,
  ) {
    const active = await client.planner_jobs.findFirst({
      where: {
        project_id: projectId,
        session_id: sessionId,
        status: { in: ['QUEUED', 'RUNNING', 'UNCERTAIN'] },
      },
      select: { id: true },
    });
    if (active)
      throw new ConflictException(
        'This planner session has unfinished durable work. Check or close its job before using the legacy endpoint.',
      );
  }

  private async assertMutationFence(
    tx: Pick<PrismaService, '$queryRaw' | 'planner_jobs'>,
    projectId: string,
    sessionId: string,
    job?: PlannerJobContext,
  ) {
    // Enqueue uses the same short transaction lock. A legacy request that
    // started earlier can finish provider work but cannot overwrite a newer job.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`planner-enqueue:${projectId}`}))::text`;
    if (job) await this.assertJobFence(tx, job);
    else await this.assertNoDurableWork(tx, projectId, sessionId);
  }

  private async assertJobFence(
    tx: Pick<PrismaService, '$queryRaw'>,
    job?: PlannerJobContext,
  ) {
    if (!job) return;
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM planner_jobs WHERE id = ${job.id} AND lease_token = ${job.token} AND status IN ('RUNNING', 'UNCERTAIN') FOR UPDATE`;
    if (!rows.length)
      throw new ConflictException(
        'Planner job was closed or superseded; late output was not published',
      );
  }

  private async currentStorageKeys(
    sessionId: string,
    keepFloors: string[] = [],
  ): Promise<string[]> {
    const rows = await this.prisma.planner_images.findMany({
      where: { session_id: sessionId, floor: { notIn: keepFloors } },
      select: { storage_key: true },
    });
    return rows.map((row) => row.storage_key);
  }

  private async cleanupUnpublished(
    staged: Array<Pick<StagedDrawing, 'id' | 'storageKey'>>,
  ) {
    if (!staged.length) return;
    try {
      // A lost commit acknowledgement is not proof of rollback. Preserve any
      // artifact referenced by a committed row; leave cleanup deferred if the DB
      // is unavailable rather than deleting a possibly published image.
      const referenced = await this.prisma.planner_images.findMany({
        where: { id: { in: staged.map((drawing) => drawing.id) } },
        select: { storage_key: true },
      });
      const keys = new Set(referenced.map((row) => row.storage_key));
      await this.removeQuietly(
        staged
          .filter((drawing) => !keys.has(drawing.storageKey))
          .map((drawing) => drawing.storageKey),
      );
    } catch {
      privacySafeSignal('planner_artifact_cleanup_deferred', {
        reason: 'persistence_uncertain',
        count: staged.length,
      });
    }
  }

  private async removeQuietly(keys: string[]): Promise<void> {
    await Promise.all(
      keys.map((key) =>
        this.storage.remove(key).catch(() => {
          privacySafeSignal('planner_storage_failure', {
            operation: 'artifact_cleanup',
            reason: 'storage_unavailable',
          });
        }),
      ),
    );
  }

  // Read-only and deterministic: derived from the stored plan, so nothing to
  // persist or audit, and no paid provider call.
  async getFeasibility(
    projectId: string,
    sessionId: string,
    scope: ProjectAccessScope,
  ): Promise<PlannerFeasibility> {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    const session = await this.prisma.planner_sessions.findFirst({
      where: { id: sessionId, project_id: projectId },
      select: { id: true, preferences_json: true, result_json: true },
    });
    if (!session) {
      throw new NotFoundException(
        `Planner session with id ${sessionId} not found`,
      );
    }

    const plan = toPlannerPlan(projectId, session.result_json, []);
    if (!plan || plan.rooms.length === 0) {
      throw new ConflictException(
        'This planner session has no generated plan to check yet',
      );
    }

    const preferences = safeParseJson(session.preferences_json);
    return {
      sessionId: session.id,
      ...buildFeasibility(
        plan,
        preferences !== null && typeof preferences === 'object'
          ? preferences
          : {},
      ),
    };
  }

  async getRevisions(projectId: string, scope: ProjectAccessScope) {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    return this.prisma.design_revisions.findMany({
      where: {
        project_id: projectId,
      },
      orderBy: {
        created_at: 'desc',
      },
    });
  }

  private async assertSessionInProject(
    sessionId: string,
    projectId: string,
  ): Promise<string> {
    const session = await this.prisma.planner_sessions.findFirst({
      where: { id: sessionId, project_id: projectId },
      select: { id: true },
    });
    if (!session) {
      throw new NotFoundException(
        `Planner session with id ${sessionId} not found`,
      );
    }
    return session.id;
  }

  private async createSession(
    projectId: string,
    preferences: unknown,
    result: unknown,
  ): Promise<string> {
    const id = `planner_${randomUUID()}`;
    await this.prisma.planner_sessions.create({
      data: {
        id,
        project_id: projectId,
        preferences_json: JSON.stringify(preferences),
        result_json: JSON.stringify(result),
        created_at: new Date().toISOString(),
      },
    });
    return id;
  }

  private async saveMessage(
    sessionId: string,
    sender: 'user' | 'bot',
    message: string,
  ): Promise<void> {
    await this.prisma.planner_messages.create({
      data: {
        id: `msg_${randomUUID()}`,
        session_id: sessionId,
        sender,
        message,
        created_at: new Date().toISOString(),
      },
    });
  }

  private async getRecentMessages(
    sessionId: string,
  ): Promise<PlannerChatHistoryEntry[]> {
    const rows = await this.prisma.planner_messages.findMany({
      where: { session_id: sessionId },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: MESSAGE_HISTORY_LIMIT,
      select: { sender: true, message: true },
    });
    return rows.reverse().map((row) => ({
      sender: row.sender === 'user' ? 'user' : 'bot',
      message: row.message,
    }));
  }
}

function toCountMap(
  groups: Array<{ session_id: string; _count: { _all: number } }>,
): Map<string, number> {
  return new Map(groups.map((group) => [group.session_id, group._count._all]));
}

function readSummary(resultJson: string): string {
  const parsed = safeParseJson(resultJson);
  if (parsed === null || typeof parsed !== 'object') return '';
  const summary = (parsed as Record<string, unknown>).summary;
  return typeof summary === 'string' ? summary : '';
}

function toFilename(floor: string, drawingType: string): string {
  const slug = `${floor}-${drawingType}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${slug || 'drawing'}.png`;
}
