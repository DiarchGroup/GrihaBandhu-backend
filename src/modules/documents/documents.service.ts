import type { Readable } from 'node:stream';
import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import type { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import {
  OBJECT_STORAGE,
  type ObjectStorage,
} from '../../infrastructure/storage/object-storage.interface';
import { NotificationsService } from '../notifications/notifications.service';
import {
  ListDocumentsDto,
  ReviewDocumentDto,
  UploadDocumentDto,
} from './dto/document.dto';
import type { Prisma, project_documents } from '../../generated/prisma/client';
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
export interface UploadedDocument {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}
const publicDocument = (row: project_documents, isLatest?: boolean) => ({
  ...(isLatest === undefined ? {} : { isLatest }),
  id: row.id,
  projectId: row.project_id,
  groupId: row.group_id,
  version: row.version,
  supersedesId: row.supersedes_id,
  title: row.title,
  filename: row.filename,
  contentType: row.content_type,
  bytes: row.bytes,
  status: row.status,
  createdBy: row.created_by,
  createdAt: row.created_at,
  reviewNote: row.review_note,
  reviewedAt: row.reviewed_at,
  downloadPath: `/api/v1/projects/${encodeURIComponent(row.project_id)}/documents/${encodeURIComponent(row.id)}/file`,
});
@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ProjectAccessResolver,
    private readonly audit: AuditLogService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    private readonly notifications: NotificationsService,
  ) {}
  async list(projectId: string, scope: ProjectAccessScope) {
    const project = await this.access.getAccessibleProject(projectId, scope);
    const rows = await this.prisma.project_documents.findMany({
      where: {
        project_id: projectId,
        organization_id: project.organization_id,
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });
    const versions = new Map<string, number>();
    for (const row of rows)
      versions.set(
        row.group_id,
        Math.max(versions.get(row.group_id) ?? 0, row.version),
      );
    return rows.map((row) =>
      publicDocument(row, row.version === versions.get(row.group_id)),
    );
  }
  async listPage(
    projectId: string,
    scope: ProjectAccessScope,
    query: ListDocumentsDto,
  ) {
    const project = await this.access.getAccessibleProject(projectId, scope);
    const where: Prisma.project_documentsWhereInput = {
      project_id: projectId,
      organization_id: project.organization_id,
      ...(query.status ? { status: query.status } : {}),
      ...(query.groupId ? { group_id: query.groupId } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { filename: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const cursor = query.before
      ? await this.prisma.project_documents.findFirst({
          where: { AND: [where, { id: query.before }] },
        })
      : null;
    if (query.before && !cursor)
      throw new NotFoundException(
        'Document cursor is outside this project or filter. Refresh the library.',
      );
    const limit = query.limit ?? 20;
    const [rows, total] = await Promise.all([
      this.prisma.project_documents.findMany({
        where,
        // Native cursor comparison retains the DB timestamp precision; JS Date
        // would truncate legacy microseconds and could skip adjacent records.
        cursor: cursor ? { id: cursor.id } : undefined,
        skip: cursor ? 1 : undefined,
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      }),
      this.prisma.project_documents.count({ where }),
    ]);
    const items = rows.slice(0, limit);
    const versions = items.length
      ? await this.prisma.project_documents.groupBy({
          by: ['group_id'],
          where: {
            project_id: projectId,
            organization_id: project.organization_id,
            group_id: { in: [...new Set(items.map((row) => row.group_id))] },
          },
          _max: { version: true },
        })
      : [];
    const latest = new Map(
      versions.map((row) => [row.group_id, row._max.version]),
    );
    return {
      items: items.map((row) =>
        publicDocument(row, latest.get(row.group_id) === row.version),
      ),
      total,
      nextBefore: rows.length > limit ? items[items.length - 1].id : null,
    };
  }
  async overview(organizationId: string) {
    const [projects, counts] = await Promise.all([
      this.prisma.projects.findMany({
        where: { organization_id: organizationId },
        select: { id: true, project_name: true, customer_name: true },
        orderBy: [{ project_name: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.project_documents.groupBy({
        by: ['project_id', 'status'],
        where: { organization_id: organizationId },
        _count: { _all: true },
      }),
    ]);
    const byProject = new Map<
      string,
      { total: number; pending: number; approved: number; rejected: number }
    >();
    for (const row of counts) {
      const summary = byProject.get(row.project_id) ?? {
        total: 0,
        pending: 0,
        approved: 0,
        rejected: 0,
      };
      summary.total += row._count._all;
      if (row.status === 'Pending') summary.pending += row._count._all;
      if (row.status === 'Approved') summary.approved += row._count._all;
      if (row.status === 'Rejected') summary.rejected += row._count._all;
      byProject.set(row.project_id, summary);
    }
    return projects.map((project) => ({
      projectId: project.id,
      projectName: project.project_name,
      customerName: project.customer_name,
      ...(byProject.get(project.id) ?? {
        total: 0,
        pending: 0,
        approved: 0,
        rejected: 0,
      }),
    }));
  }

  async upload(
    projectId: string,
    scope: ProjectAccessScope,
    dto: UploadDocumentDto,
    file: UploadedDocument | undefined,
    actorId: string,
  ) {
    const project = await this.access.getAccessibleProject(projectId, scope);
    if (!file?.buffer?.length || file.buffer.length > MAX_DOCUMENT_BYTES)
      throw new BadRequestException(
        'Upload a PDF, PNG or JPEG file up to 5 MiB',
      );
    const data = file.buffer;
    const contentType =
      data.subarray(0, 5).toString() === '%PDF-'
        ? 'application/pdf'
        : data
              .subarray(0, 8)
              .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          ? 'image/png'
          : data[0] === 255 && data[1] === 216 && data[2] === 255
            ? 'image/jpeg'
            : null;
    if (!contentType || file.mimetype !== contentType)
      throw new BadRequestException(
        'File contents must match PDF, PNG or JPEG type',
      );
    const filename =
      file.originalname
        .split(/[\\/]/)
        .pop()
        ?.split('')
        .filter(
          (char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127,
        )
        .join('')
        .slice(0, 200) || 'document';
    const hash = createHash('sha256')
      .update(
        JSON.stringify({
          title: dto.title,
          supersedesId: dto.supersedesId ?? null,
          filename,
          contentType,
        }),
      )
      .update(data)
      .digest('hex');
    const prior = await this.prisma.project_documents.findUnique({
      where: {
        organization_id: project.organization_id,
        project_id_request_key: {
          project_id: projectId,
          request_key: dto.requestKey,
        },
      },
    });
    if (prior) {
      if (prior.content_hash !== hash || prior.created_by !== actorId)
        throw new ConflictException(
          'This upload key belongs to another submission',
        );
      return publicDocument(prior);
    }
    const id = randomUUID();
    const key = `documents/${id}`;
    try {
      await this.storage.put(key, data);
    } catch {
      throw new ServiceUnavailableException(
        'File storage is unavailable. Your document was not saved.',
      );
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`document-request:${projectId}:${dto.requestKey}`}))::text`;
        const duplicate = await tx.project_documents.findUnique({
          where: {
            organization_id: project.organization_id,
            project_id_request_key: {
              project_id: projectId,
              request_key: dto.requestKey,
            },
          },
        });
        if (duplicate) {
          if (
            duplicate.content_hash !== hash ||
            duplicate.created_by !== actorId
          )
            throw new ConflictException(
              'This upload key belongs to another submission',
            );
          return duplicate;
        }
        let groupId: string = id;
        let version = 1;
        if (dto.supersedesId) {
          const previous = await tx.project_documents.findFirst({
            where: {
              id: dto.supersedesId,
              project_id: projectId,
              organization_id: project.organization_id,
            },
          });
          if (!previous)
            throw new NotFoundException('Previous document not found');
          groupId = previous.group_id;
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`document-group:${groupId}`}))::text`;
          const latest = await tx.project_documents.findFirst({
            where: {
              group_id: groupId,
              project_id: projectId,
              organization_id: project.organization_id,
            },
            orderBy: { version: 'desc' },
          });
          if (latest?.id !== previous.id)
            throw new ConflictException(
              'A newer version already exists. Refresh the library before uploading.',
            );
          version = previous.version + 1;
        }
        const created = await tx.project_documents.create({
          data: {
            id,
            organization_id: project.organization_id,
            project_id: projectId,
            group_id: groupId,
            version,
            supersedes_id: dto.supersedesId,
            request_key: dto.requestKey,
            content_hash: hash,
            title: dto.title,
            filename,
            content_type: contentType,
            bytes: data.length,
            storage_key: key,
            created_by: actorId,
          },
        });
        await this.audit.record(
          {
            actorUserId: actorId,
            organizationId: project.organization_id,
            projectId,
            action: 'document.upload',
            resourceType: 'project_documents',
            resourceId: id,
            afterJson: { title: dto.title, version, bytes: data.length },
          },
          tx,
        );
        return created;
      });
      if (row.id !== id) await this.storage.remove(key).catch(() => undefined);
      return publicDocument(row);
    } catch (error) {
      await this.storage.remove(key).catch(() => undefined);
      throw error;
    }
  }
  async review(
    projectId: string,
    id: string,
    scope: ProjectAccessScope,
    dto: ReviewDocumentDto,
    actorId: string,
  ) {
    const project = await this.access.getAccessibleProject(projectId, scope);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`document-review:${id}`}))::text`;
      const row = await tx.project_documents.findFirst({
        where: {
          id,
          project_id: projectId,
          organization_id: project.organization_id,
        },
      });
      if (!row) throw new NotFoundException('Document not found');
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`document-group:${row.group_id}`}))::text`;
      if (row.status !== 'Pending') {
        if (
          row.status === dto.status &&
          row.review_note === dto.note &&
          row.reviewed_by === actorId
        )
          return publicDocument(row);
        throw new ConflictException(
          'This version has already been reviewed. Upload a new version to request another review.',
        );
      }
      const latest = await tx.project_documents.findFirst({
        where: {
          group_id: row.group_id,
          project_id: projectId,
          organization_id: project.organization_id,
        },
        orderBy: { version: 'desc' },
      });
      if (latest?.id !== id)
        throw new ConflictException(
          'This version has been superseded. Review the latest version instead.',
        );
      const updated = await tx.project_documents.update({
        where: {
          id,
          project_id: projectId,
          organization_id: project.organization_id,
        },
        data: {
          status: dto.status,
          review_note: dto.note,
          reviewed_by: actorId,
          reviewed_at: new Date(),
        },
      });
      await this.audit.record(
        {
          actorUserId: actorId,
          organizationId: project.organization_id,
          projectId,
          action: 'document.review',
          resourceType: 'project_documents',
          resourceId: id,
          afterJson: dto,
        },
        tx,
      );
      await this.notifications.publish(tx, {
        userId: row.created_by,
        eventKey: `document-review:${id}`,
        category: 'document_review',
        title: `Document ${dto.status.toLowerCase()}`,
        body: `${row.title} (version ${row.version}): ${dto.note}`,
        resourcePath: `/account-documents?project=${encodeURIComponent(projectId)}`,
      });
      return publicDocument(updated);
    });
  }
  async open(projectId: string, id: string, scope: ProjectAccessScope) {
    const project = await this.access.getAccessibleProject(projectId, scope);
    const row = await this.prisma.project_documents.findFirst({
      where: {
        id,
        project_id: projectId,
        organization_id: project.organization_id,
      },
    });
    if (!row) throw new NotFoundException('Document not found');
    let stream: Readable;
    try {
      stream = await this.storage.openRead(row.storage_key);
    } catch {
      throw new ServiceUnavailableException(
        'The saved document file is temporarily unavailable. Retry later or contact your project team.',
      );
    }
    return {
      stream,
      contentType: row.content_type,
      bytes: row.bytes,
      filename: `${row.id}.${row.content_type === 'application/pdf' ? 'pdf' : row.content_type === 'image/png' ? 'png' : 'jpg'}`,
    };
  }
}
