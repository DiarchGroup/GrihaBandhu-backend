import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { DesignsService } from './designs.service';

function serviceWith(prisma: Partial<Record<string, unknown>>) {
  const projectAccessResolver = {
    getAccessibleProject: jest.fn().mockResolvedValue({
      id: 'proj_1',
      organization_id: 'org_1',
    }),
  } as unknown as ProjectAccessResolver;
  const auditLogService = {
    record: jest.fn(),
  } as unknown as AuditLogService;
  const service = new DesignsService(
    prisma as unknown as PrismaService,
    projectAccessResolver,
    auditLogService,
  );
  return { service, projectAccessResolver };
}

describe('DesignsService.getDesignsForProject', () => {
  it('merges AI planner drawings ahead of catalog documents', async () => {
    const prisma = {
      design_documents: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'doc_1',
            title: '2D Floor Plans',
            status: 'Approved',
            description: 'Manual',
            file_type: 'pdf',
            version: 'Rev 1',
            file_url: '/files/a.pdf',
            sort_order: 0,
          },
        ]),
      },
      design_revisions: { count: jest.fn().mockResolvedValue(1) },
      planner_sessions: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 'planner_1', created_at: '2026-08-05T10:00:00.000Z' },
          ]),
      },
      planner_images: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'plimg_1',
            session_id: 'planner_1',
            floor: 'Ground floor',
            drawing_type: 'floor-plan',
            content_type: 'image/png',
            bytes: 1200,
            created_at: '2026-08-05T10:00:00.000Z',
            sort_order: 0,
          },
          {
            id: 'plimg_2',
            session_id: 'planner_1',
            floor: 'Ground floor',
            drawing_type: 'electrical',
            content_type: 'image/png',
            bytes: 1300,
            created_at: '2026-08-05T10:01:00.000Z',
            sort_order: 1,
          },
        ]),
      },
    };

    const { service } = serviceWith(prisma);
    const result = await service.getDesignsForProject('proj_1', {
      type: 'ALL',
    });

    expect(result.revisions).toEqual({
      freeLimit: 3,
      used: 1,
      remaining: 2,
    });
    expect(result.documents).toHaveLength(3);
    expect(result.documents[0]).toMatchObject({
      id: 'plimg_1',
      source: 'ai-planner',
      title: 'Floor plan — Ground floor',
      status: 'AI Generated',
      fileUrl: '/api/v1/projects/proj_1/ai-planner/images/plimg_1',
      drawingType: 'floor-plan',
    });
    expect(result.documents[2]).toMatchObject({
      id: 'doc_1',
      source: 'catalog',
      title: '2D Floor Plans',
    });
  });

  it('returns catalog only when no AI drawings exist', async () => {
    const prisma = {
      design_documents: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      design_revisions: { count: jest.fn().mockResolvedValue(0) },
      planner_sessions: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 'planner_chat', created_at: '2026-08-05T10:00:00.000Z' },
          ]),
      },
      planner_images: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    const { service } = serviceWith(prisma);
    const result = await service.getDesignsForProject('proj_1', {
      type: 'MEMBER',
      userId: 'u1',
    });

    expect(result.documents).toEqual([]);
    expect(result.revisions.remaining).toBe(3);
  });
});

import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  PERMISSIONS,
  ROLE_CATALOG,
  ROLES,
} from '../../common/constants/permissions';
import { PROJECT_PERMISSIONS_KEY } from '../../common/decorators/project-permissions.decorator';
import { DesignsController } from './designs.controller';
import { CreateDesignRevisionDto } from './dto/create-design-revision.dto';
import { ReviewDesignRevisionDto } from './dto/review-design-revision.dto';

const scope = { type: 'MEMBER' as const, userId: 'homeowner' };
function revisionService(used = 0) {
  const row = { id: 'rev_1', project_id: 'proj_1', status: 'Submitted' };
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    design_revisions: {
      count: jest.fn().mockResolvedValue(used),
      create: jest.fn().mockResolvedValue(row),
      findFirst: jest.fn().mockResolvedValue(row),
      findUnique: jest.fn().mockResolvedValue(null),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findFirstOrThrow: jest
        .fn()
        .mockResolvedValue({ ...row, status: 'Completed' }),
    },
  };
  const prisma = {
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    design_revisions: { findMany: jest.fn().mockResolvedValue([row]) },
  };
  const access = {
    getAccessibleProject: jest
      .fn()
      .mockResolvedValue({ organization_id: 'org_1' }),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new DesignsService(
    prisma as unknown as PrismaService,
    access as unknown as ProjectAccessResolver,
    audit as unknown as AuditLogService,
  );
  return { service, tx, prisma, access, audit };
}

describe('revision workflow', () => {
  const review = {
    status: 'Completed',
    expectedStatus: 'Submitted',
    note: 'Updated plan is in the floor plans tab.',
  };
  it('grants homeowner request permission without staff review/upload authority', () => {
    const homeowner = ROLE_CATALOG.find(
      (r) => r.id === ROLES.CLIENT_HOMEOWNER,
    )!;
    expect(homeowner.permissions).toContain(
      PERMISSIONS.DRAWING_REQUEST_REVISION,
    );
    expect(homeowner.permissions).not.toContain(
      PERMISSIONS.DRAWING_UPLOAD_REVISION,
    );
    expect(
      Reflect.getMetadata(
        PROJECT_PERMISSIONS_KEY,
        Object.getOwnPropertyDescriptor(
          DesignsController.prototype,
          'createRevision',
        )!.value as object,
      ),
    ).toContain(PERMISSIONS.DRAWING_REQUEST_REVISION);
    expect(
      Reflect.getMetadata(
        PROJECT_PERMISSIONS_KEY,
        Object.getOwnPropertyDescriptor(
          DesignsController.prototype,
          'reviewRevision',
        )!.value as object,
      ),
    ).toContain(PERMISSIONS.DRAWING_UPLOAD_REVISION);
    expect(
      Reflect.getMetadata(
        PROJECT_PERMISSIONS_KEY,
        Object.getOwnPropertyDescriptor(
          DesignsController.prototype,
          'listRevisions',
        )!.value as object,
      ),
    ).toContain(PERMISSIONS.DRAWING_VIEW);
  });
  it('locks the project before counting and atomically saves a scoped request and audit', async () => {
    const { service, tx, audit } = revisionService(2);
    await service.createRevision(
      'proj_1',
      scope,
      { drawingType: '2D floor plan', details: '  Extend kitchen  ' },
      'homeowner',
    );
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.design_revisions.count.mock.invocationCallOrder[0],
    );
    expect(tx.$queryRaw.mock.calls[0][1]).toBe('proj_1');
    expect(tx.design_revisions.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        project_id: 'proj_1',
        details: 'Extend kitchen',
        status: 'Submitted',
        requested_by: 'homeowner',
      }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'design_revision.create',
        organizationId: 'org_1',
      }),
      tx,
    );
  });
  it('blocks the fourth request without writing or charging', async () => {
    const { service, tx, audit } = revisionService(3);
    await expect(
      service.createRevision('proj_1', scope, {
        drawingType: 'floor-plan',
        details: 'Extend kitchen',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(tx.design_revisions.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('denies inaccessible projects before reads and writes', async () => {
    const { service, tx, access, prisma } = revisionService();
    access.getAccessibleProject.mockRejectedValue(new NotFoundException());
    await expect(service.listRevisions('other', scope)).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      service.createRevision('other', scope, {
        drawingType: 'floor-plan',
        details: 'Extend kitchen',
      }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.reviewRevision('other', 'rev_1', scope, review),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.design_revisions.findMany).not.toHaveBeenCalled();
    expect(tx.design_revisions.create).not.toHaveBeenCalled();
    expect(tx.design_revisions.updateMany).not.toHaveBeenCalled();
  });
  it('lists history only within the accessible project', async () => {
    const { service, prisma } = revisionService();
    await service.listRevisions('proj_1', scope);
    expect(prisma.design_revisions.findMany).toHaveBeenCalledWith({
      where: { project_id: 'proj_1' },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });
  });
  it('saves review status, reviewer and homeowner feedback with an audit', async () => {
    const { service, tx, audit } = revisionService();
    await service.reviewRevision('proj_1', 'rev_1', scope, review, 'architect');
    expect(tx.design_revisions.updateMany).toHaveBeenCalledWith({
      where: { id: 'rev_1', project_id: 'proj_1', status: 'Submitted' },
      data: expect.objectContaining({
        status: 'Completed',
        review_note: review.note,
        reviewed_by: 'architect',
        reviewed_at: expect.any(Date),
      }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'design_revision.review',
        projectId: 'proj_1',
      }),
      tx,
    );
  });
  it('cannot review a request belonging to another project', async () => {
    const { service, tx } = revisionService();
    tx.design_revisions.findFirst.mockResolvedValue(null as never);
    await expect(
      service.reviewRevision('proj_1', 'other_revision', scope, review),
    ).rejects.toThrow(NotFoundException);
    expect(tx.design_revisions.findFirst).toHaveBeenCalledWith({
      where: { id: 'other_revision', project_id: 'proj_1' },
    });
    expect(tx.design_revisions.updateMany).not.toHaveBeenCalled();
  });
  it.each(['Completed', 'Rejected', 'In review'])(
    'rejects stale or closed %s requests',
    async (status) => {
      const { service, tx } = revisionService();
      tx.design_revisions.findFirst.mockResolvedValue({
        id: 'rev_1',
        project_id: 'proj_1',
        status,
      });
      await expect(
        service.reviewRevision('proj_1', 'rev_1', scope, review),
      ).rejects.toThrow(ConflictException);
      expect(tx.design_revisions.updateMany).not.toHaveBeenCalled();
    },
  );
  it('rejects a concurrent reviewer update without overwriting or auditing', async () => {
    const { service, tx, audit } = revisionService();
    tx.design_revisions.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.reviewRevision('proj_1', 'rev_1', scope, review),
    ).rejects.toThrow(ConflictException);
    expect(audit.record).not.toHaveBeenCalled();
  });
  it('propagates audit failure out of the transaction', async () => {
    const { service, audit } = revisionService();
    audit.record.mockRejectedValue(new Error('audit unavailable'));
    await expect(
      service.createRevision('proj_1', scope, {
        drawingType: 'floor-plan',
        details: 'Extend kitchen',
      }),
    ).rejects.toThrow('audit unavailable');
  });
  it('validates trimmed details, drawing types, review notes and status', async () => {
    for (const input of [
      { drawingType: 'unknown', details: 'valid' },
      { drawingType: 'floor-plan', details: '   ' },
      { drawingType: 'floor-plan', details: 'x'.repeat(5001) },
    ]) {
      expect(
        (await validate(plainToInstance(CreateDesignRevisionDto, input)))
          .length,
      ).toBeGreaterThan(0);
    }
    expect(
      await validate(
        plainToInstance(CreateDesignRevisionDto, {
          drawingType: 'Plumbing layout',
          details: 'Move pipe',
        }),
      ),
    ).toHaveLength(0);
    expect(
      (
        await validate(
          plainToInstance(ReviewDesignRevisionDto, {
            status: 'Paid',
            expectedStatus: 'Completed',
            note: '  ',
          }),
        )
      ).length,
    ).toBeGreaterThan(0);
  });
});

it('retries one submission without consuming another quota slot', async () => {
  const { service, tx, audit } = revisionService(3);
  const dto = {
    drawingType: 'floor-plan',
    details: 'Move kitchen',
    requestKey: '4047a601-e712-44fb-82ba-b5220979b83c',
  };
  const existing = {
    id: `revision_${dto.requestKey}`,
    project_id: 'proj_1',
    requested_by: 'homeowner',
    details: dto.details,
    drawing_type: dto.drawingType,
  };
  tx.design_revisions.findUnique.mockResolvedValue(existing as never);
  expect(
    await service.createRevision('proj_1', scope, dto, 'homeowner'),
  ).toEqual(existing);
  expect(tx.design_revisions.count).not.toHaveBeenCalled();
  expect(tx.design_revisions.create).not.toHaveBeenCalled();
  expect(audit.record).not.toHaveBeenCalled();
});
it('cannot reuse another submission key or change its payload', async () => {
  const { service, tx } = revisionService();
  tx.design_revisions.findUnique.mockResolvedValue({
    project_id: 'other',
  } as never);
  await expect(
    service.createRevision(
      'proj_1',
      scope,
      {
        drawingType: 'floor-plan',
        details: 'Move kitchen',
        requestKey: '4047a601-e712-44fb-82ba-b5220979b83c',
      },
      'homeowner',
    ),
  ).rejects.toThrow(ConflictException);
});

it('requires a status transition so concurrent in-review updates cannot overwrite feedback', async () => {
  const { service, tx } = revisionService();
  tx.design_revisions.findFirst.mockResolvedValue({
    id: 'rev_1',
    project_id: 'proj_1',
    status: 'In review',
  });
  await expect(
    service.reviewRevision('proj_1', 'rev_1', scope, {
      status: 'In review',
      expectedStatus: 'In review',
      note: 'Replace feedback',
    }),
  ).rejects.toThrow(ConflictException);
  expect(tx.design_revisions.updateMany).not.toHaveBeenCalled();
});
