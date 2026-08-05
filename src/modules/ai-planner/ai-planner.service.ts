import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AI_PROVIDER } from '../../infrastructure/ai/ai-provider.interface';
import type {
  AiProvider,
  FloorPlanImage,
  PlannerChatHistoryEntry,
  PlannerGenerateResult,
} from '../../infrastructure/ai/ai-provider.interface';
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
import type {
  PlannerChatResponse,
  PlannerGenerateResponse,
  PlannerSessionDetail,
  PlannerSessionListResponse,
} from './planner-response.types';

const CONTENT_TYPE_PNG = 'image/png';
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
  private readonly logger = new Logger(AiPlannerService.name);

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
  ): Promise<PlannerGenerateResponse> {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    if (dto.sessionId) {
      await this.assertSessionInProject(dto.sessionId, projectId);
    }

    // dto carries an extra sessionId key that PlannerPreferences does not
    // declare; the provider's normalize() never reads it, so it is inert.
    const result = await this.aiProvider.generatePlan(dto);

    const sessionId = dto.sessionId ?? `planner_${randomUUID()}`;
    const staged = await this.writeDrawings(
      projectId,
      sessionId,
      result.floorPlans,
    );

    const supersededKeys = dto.sessionId
      ? await this.currentStorageKeys(sessionId)
      : [];

    await this.persistSession(projectId, sessionId, dto, result, staged);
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
        drawingTypes: dto.drawingTypes ?? ['floor-plan'],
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
        orderBy: { created_at: 'desc' },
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
        orderBy: { created_at: 'asc' },
        take: SESSION_DETAIL_MESSAGE_LIMIT,
      }),
    ]);

    return {
      id: session.id,
      projectId: session.project_id,
      createdAt: session.created_at,
      preferences: safeParseJson(session.preferences_json),
      plan: toPlannerPlan(projectId, session.result_json, images),
      messages: messages.map((row) => ({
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
      this.logger.error(
        `planner_images ${image.id} references missing storage key ${image.storage_key}`,
      );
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
    } catch (error) {
      this.logger.error(
        `Failed to store planner drawings for session ${sessionId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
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
      await tx.planner_sessions.upsert({
        where: { id: sessionId },
        update: {
          preferences_json: preferencesJson,
          result_json: resultJson,
        },
        create: {
          id: sessionId,
          project_id: projectId,
          preferences_json: preferencesJson,
          result_json: resultJson,
          created_at: createdAt,
        },
      });

      // Regenerating replaces the session's plan in place: one session is one
      // thread with one current plan, which is what "reload a session" means.
      // Two plans side by side means omitting sessionId to get a new session.
      await tx.planner_images.deleteMany({ where: { session_id: sessionId } });
      if (imageRows.length > 0) {
        await tx.planner_images.createMany({ data: imageRows });
      }
    });
  }

  private async currentStorageKeys(sessionId: string): Promise<string[]> {
    const rows = await this.prisma.planner_images.findMany({
      where: { session_id: sessionId },
      select: { storage_key: true },
    });
    return rows.map((row) => row.storage_key);
  }

  private async removeQuietly(keys: string[]): Promise<void> {
    await Promise.all(
      keys.map((key) =>
        this.storage.remove(key).catch((error: unknown) => {
          this.logger.warn(
            `Could not remove orphaned drawing ${key}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }),
      ),
    );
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
      orderBy: { created_at: 'desc' },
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
