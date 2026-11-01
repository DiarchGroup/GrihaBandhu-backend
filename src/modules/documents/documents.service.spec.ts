import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DocumentsService } from './documents.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { ObjectStorage } from '../../infrastructure/storage/object-storage.interface';
import type { project_documents } from '../../generated/prisma/client';
const scope = { type: 'ORGANIZATION' as const, organizationId: 'org' };
function row(overrides: Partial<project_documents> = {}): project_documents {
  return {
    id: 'version-one',
    organization_id: 'org',
    project_id: 'project',
    group_id: 'group',
    version: 1,
    supersedes_id: null,
    request_key: 'key',
    content_hash: 'hash',
    title: 'Agreement',
    filename: 'agreement.pdf',
    content_type: 'application/pdf',
    bytes: 16,
    storage_key: 'private-file',
    status: 'Pending',
    created_by: 'author',
    review_note: null,
    reviewed_by: null,
    reviewed_at: null,
    created_at: new Date('2026-10-31T00:00:00Z'),
    ...overrides,
  };
}
function setup() {
  const documents = {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    groupBy: jest.fn(),
    update: jest.fn(),
  };
  const raw = jest.fn().mockResolvedValue([]);
  const transaction = { project_documents: documents, $queryRaw: raw };
  const prisma = {
    ...transaction,
    $transaction: <T>(run: (tx: typeof transaction) => Promise<T>) =>
      run(transaction),
  } as unknown as PrismaService;
  const access = {
    getAccessibleProject: jest
      .fn()
      .mockResolvedValue({ id: 'project', organization_id: 'org' }),
  } as unknown as ProjectAccessResolver;
  const auditRecord = jest.fn().mockResolvedValue(undefined);
  const audit = { record: auditRecord } as unknown as AuditLogService;
  const notifications = {
    publish: jest.fn(),
  } as unknown as NotificationsService;
  const storageOpen = jest.fn();
  const storageRemove = jest.fn();
  const storage = {
    put: jest.fn(),
    openRead: storageOpen,
    remove: storageRemove,
  } as unknown as ObjectStorage;
  return {
    documents,
    raw,
    auditRecord,
    storageOpen,
    storageRemove,
    service: new DocumentsService(
      prisma,
      access,
      audit,
      storage,
      notifications,
    ),
  };
}
describe('document history and review boundaries', () => {
  it('returns server-derived latest flags even when a filter only includes older versions', async () => {
    const { service, documents } = setup();
    documents.findMany.mockResolvedValue([
      row(),
      row({ id: 'next-row', group_id: 'other' }),
    ]);
    documents.count.mockResolvedValue(3);
    documents.groupBy.mockResolvedValue([
      { group_id: 'group', _max: { version: 2 } },
    ]);
    const page = await service.listPage('project', scope, {
      limit: 1,
      status: 'Pending',
    });
    expect(page.total).toBe(3);
    expect(page.nextBefore).toBe('version-one');
    expect(page.items).toHaveLength(1);
    expect(page.items[0].isLatest).toBe(false);
    expect(documents.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organization_id: 'org',
          project_id: 'project',
          group_id: { in: ['group'] },
        },
      }),
    );
  });
  it('rejects a cursor outside the requested project/filter before listing data', async () => {
    const { service, documents } = setup();
    documents.findFirst.mockResolvedValue(null);
    await expect(
      service.listPage('project', scope, {
        before: 'foreign',
        status: 'Approved',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(documents.findMany).not.toHaveBeenCalled();
  });
  it('does not approve a superseded pending version', async () => {
    const { service, documents, auditRecord } = setup();
    documents.findFirst
      .mockResolvedValueOnce(row())
      .mockResolvedValueOnce(row({ id: 'newer', version: 2 }));
    await expect(
      service.review(
        'project',
        'version-one',
        scope,
        { status: 'Approved', note: 'reviewed' },
        'reviewer',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(documents.update).not.toHaveBeenCalled();
    expect(auditRecord).not.toHaveBeenCalled();
  });
  it('retains idempotent terminal review history after a newer version exists', async () => {
    const { service, documents } = setup();
    documents.findFirst.mockResolvedValue(
      row({
        status: 'Approved',
        review_note: 'reviewed',
        reviewed_by: 'reviewer',
      }),
    );
    await expect(
      service.review(
        'project',
        'version-one',
        scope,
        { status: 'Approved', note: 'reviewed' },
        'reviewer',
      ),
    ).resolves.toMatchObject({ status: 'Approved', version: 1 });
    expect(documents.update).not.toHaveBeenCalled();
  });
  it('reports unavailable saved bytes without inventing a download or removing metadata', async () => {
    const { service, documents, storageOpen, storageRemove } = setup();
    documents.findFirst.mockResolvedValue(row());
    storageOpen.mockRejectedValueOnce(new Error('private storage failure'));
    await expect(
      service.open('project', 'version-one', scope),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(storageRemove).not.toHaveBeenCalled();
  });
});
