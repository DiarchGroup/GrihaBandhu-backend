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
