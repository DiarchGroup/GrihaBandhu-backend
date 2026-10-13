import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { site_logs } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { OBJECT_STORAGE } from '../../infrastructure/storage/object-storage.interface';
import type { ObjectStorage } from '../../infrastructure/storage/object-storage.interface';
import { CreateSiteLogDto } from './dto/create-site-log.dto';
import { ListSiteLogsDto } from './dto/list-site-logs.dto';
import { toDbDate, todayIst } from './site-log-date';

export const MAX_PHOTOS = 6;
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

// The subset of Express.Multer.File this service reads.
export interface UploadedPhoto {
  buffer: Buffer;
  size: number;
}

const CONTENT_TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
} as const;
type PhotoExt = keyof typeof CONTENT_TYPES;

const PHOTO_KEY = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;

// The type is read from the bytes, not from the client's Content-Type or file
// name: these files are served back inline to other users, so a caller must
// not be able to label arbitrary content as an image.
function sniffImage(data: Buffer): PhotoExt | null {
  if (data.length < 12) return null;
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpg';
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
    return 'png';
  }
  if (
    data.toString('ascii', 0, 4) === 'RIFF' &&
    data.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function storageKey(projectId: string, photoKey: string): string {
  return `site-logs/${projectId}/${photoKey}`;
}

function toResponse(row: site_logs) {
  return {
    id: row.id,
    projectId: row.project_id,
    logDate: row.log_date.toISOString().slice(0, 10),
    summary: row.summary,
    labourCount: row.labour_count,
    weather: row.weather,
    photoKeys: row.photo_keys,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class SiteLogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly auditLogService: AuditLogService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async create(
    projectId: string,
    scope: ProjectAccessScope,
    dto: CreateSiteLogDto,
    photos: UploadedPhoto[],
    actorUserId: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    if (photos.length > MAX_PHOTOS) {
      throw new BadRequestException(`At most ${MAX_PHOTOS} photos per log`);
    }
    const logDate = dto.logDate ?? todayIst();
    if (logDate > todayIst()) {
      throw new BadRequestException('logDate cannot be in the future');
    }
    // Validate every photo before storing any, so a bad file leaves nothing behind.
    const typed = photos.map((photo) => {
      if (photo.size > MAX_PHOTO_BYTES) {
        throw new PayloadTooLargeException('Each photo must be 8 MB or less');
      }
      const ext = sniffImage(photo.buffer);
      if (!ext) {
        throw new BadRequestException('Photos must be JPEG, PNG, or WebP');
      }
      return { buffer: photo.buffer, key: `${randomUUID()}.${ext}` };
    });

    const stored: string[] = [];
    try {
      for (const photo of typed) {
        await this.storage.put(storageKey(projectId, photo.key), photo.buffer);
        stored.push(photo.key);
      }
      const created = await this.prisma.site_logs.create({
        data: {
          id: `sitelog_${randomUUID()}`,
          project_id: projectId,
          log_date: toDbDate(logDate),
          summary: dto.summary.trim(),
          labour_count: dto.labourCount ?? null,
          weather: dto.weather?.trim() || null,
          photo_keys: stored,
          created_by: actorUserId,
        },
      });
      await this.auditLogService.record({
        actorUserId,
        organizationId: project.organization_id,
        projectId,
        action: 'site_log.create',
        resourceType: 'site_logs',
        resourceId: created.id,
        afterJson: created,
      });
      return toResponse(created);
    } catch (error) {
      // Don't leave orphaned files when storage or the insert fails midway.
      await Promise.all(
        stored.map((key) => this.storage.remove(storageKey(projectId, key))),
      );
      throw error;
    }
  }

  async list(
    projectId: string,
    scope: ProjectAccessScope,
    query: ListSiteLogsDto,
  ) {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    const [rows, total] = await Promise.all([
      this.prisma.site_logs.findMany({
        where: { project_id: projectId },
        orderBy: [{ log_date: 'desc' }, { created_at: 'desc' }],
        take: limit,
        skip: offset,
      }),
      this.prisma.site_logs.count({ where: { project_id: projectId } }),
    ]);
    return { logs: rows.map(toResponse), total, limit, offset };
  }

  async openPhoto(
    projectId: string,
    key: string,
    scope: ProjectAccessScope,
  ): Promise<{ stream: Readable; contentType: string }> {
    const match = PHOTO_KEY.exec(key);
    if (!match) {
      throw new NotFoundException('Photo not found');
    }
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    // The key must belong to a log of THIS project — the path alone is not
    // proof, and this keeps another project's keys answering 404.
    const owner = await this.prisma.site_logs.findFirst({
      where: { project_id: projectId, photo_keys: { has: key } },
      select: { id: true },
    });
    if (!owner) {
      throw new NotFoundException('Photo not found');
    }

    return {
      stream: await this.storage.openRead(storageKey(projectId, key)),
      contentType: CONTENT_TYPES[match[1] as PhotoExt],
    };
  }
}
