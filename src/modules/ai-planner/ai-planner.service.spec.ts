import { Readable } from 'node:stream';
import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type {
  AiProvider,
  PlannerGenerateResult,
} from '../../infrastructure/ai/ai-provider.interface';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { ObjectStorage } from '../../infrastructure/storage/object-storage.interface';
import { AiPlannerService } from './ai-planner.service';
import { PlannerPreferencesDto } from './dto/planner-preferences.dto';

const SCOPE = { type: 'ORGANIZATION' as const, organizationId: 'org_1' };

const PREFS: PlannerPreferencesDto = {
  bhk: '3',
  kitchen: 'modular',
  specials: [],
  features: [],
  vastu: 'north-facing',
};

function planWith(
  floorPlans: PlannerGenerateResult['floorPlans'],
): PlannerGenerateResult {
  return {
    summary: 'A 3BHK concept',
    rooms: [],
    extraInfo: '',
    estimatedCost: '80 lakh',
    vastuScore: '8/10',
    nextStep: 'Review with an architect',
    floorPlans,
  };
}

// In-memory ObjectStorage; `failOn` makes the Nth put reject so the cleanup
// path can be exercised without touching a disk.
function fakeStorage(failOnPutIndex?: number) {
  const files = new Map<string, Buffer>();
  let puts = 0;
  const removed: string[] = [];

  // Held as locals so assertions reference the mock directly; asserting on
  // `storage.put` would trip @typescript-eslint/unbound-method.
  const put = jest.fn((key: string, data: Buffer) => {
    if (puts++ === failOnPutIndex)
      return Promise.reject(new Error('disk full'));
    files.set(key, data);
    return Promise.resolve({ key, bytes: data.byteLength });
  });
  const openRead = jest.fn((key: string) => {
    const file = files.get(key);
    if (!file) return Promise.reject(new NotFoundException('File not found'));
    return Promise.resolve(Readable.from(file));
  });
  const remove = jest.fn((key: string) => {
    removed.push(key);
    files.delete(key);
    return Promise.resolve();
  });

  const storage: ObjectStorage = { put, openRead, remove };

  return { storage, files, removed, put, openRead, remove };
}

function serviceWith(
  prisma: Partial<Record<string, unknown>>,
  provider: Partial<AiProvider>,
  storage: ObjectStorage,
) {
  const getAccessibleProject = jest
    .fn()
    .mockResolvedValue({ id: 'proj_1', organization_id: 'org_1' });
  const resolver = {
    getAccessibleProject,
  } as unknown as ProjectAccessResolver;
  const audit = { record: jest.fn() } as unknown as AuditLogService;

  const service = new AiPlannerService(
    prisma as unknown as PrismaService,
    resolver,
    audit,
    provider as AiProvider,
    storage,
  );
  return { service, getAccessibleProject, audit };
}

// Minimal Prisma double for the generate path.
function generatePrisma() {
  return {
    planner_sessions: {
      findFirst: jest.fn().mockResolvedValue({ id: 'planner_existing' }),
      upsert: jest.fn(),
      create: jest.fn(),
    },
    planner_images: {
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    planner_messages: { create: jest.fn() },
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<void>) =>
      fn({
        planner_sessions: { upsert: jest.fn() },
        planner_images: {
          deleteMany: jest.fn(),
          createMany: jest.fn(),
        },
      }),
    ),
  };
}

describe('AiPlannerService.generate', () => {
  it('writes nothing and returns no drawings when the provider yields none (stub provider)', async () => {
    const { storage, files, put } = fakeStorage();
    const prisma = generatePrisma();
    const { service } = serviceWith(
      prisma,
      { generatePlan: jest.fn().mockResolvedValue(planWith([])) },
      storage,
    );

    const response = await service.generate('proj_1', SCOPE, PREFS);

    expect(response.result.floorPlans).toEqual([]);
    expect(put).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
    // The session is still persisted, so the text plan remains reloadable.
    expect(prisma.$transaction).toHaveBeenCalled();
  });

  it('returns URL references and never leaks base64 into the response', async () => {
    const { storage, files } = fakeStorage();
    const { service } = serviceWith(
      generatePrisma(),
      {
        generatePlan: jest.fn().mockResolvedValue(
          planWith([
            {
              floor: 'Ground floor',
              drawingType: 'floor-plan',
              imageBase64: Buffer.from('png-bytes').toString('base64'),
            },
          ]),
        ),
      },
      storage,
    );

    const response = await service.generate('proj_1', SCOPE, PREFS);

    expect(response.result.floorPlans).toHaveLength(1);
    const [drawing] = response.result.floorPlans;
    expect(drawing.url).toBe(
      `/api/v1/projects/proj_1/ai-planner/images/${drawing.id}`,
    );
    expect(drawing.bytes).toBe(Buffer.from('png-bytes').byteLength);
    expect(JSON.stringify(response)).not.toContain('imageBase64');

    // Bytes really were written, under a project/session-scoped key.
    const [key] = [...files.keys()];
    expect(key).toBe(`planner/proj_1/${response.sessionId}/${drawing.id}.png`);
  });

  it('cleans up already-written files and 503s when a later write fails', async () => {
    const { storage, files, removed } = fakeStorage(1);
    const prisma = generatePrisma();
    const { service } = serviceWith(
      prisma,
      {
        generatePlan: jest.fn().mockResolvedValue(
          planWith([
            {
              floor: 'Ground floor',
              drawingType: 'floor-plan',
              imageBase64: 'AAAA',
            },
            {
              floor: 'First floor',
              drawingType: 'floor-plan',
              imageBase64: 'BBBB',
            },
          ]),
        ),
      },
      storage,
    );

    await expect(
      service.generate('proj_1', SCOPE, PREFS),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(removed).toHaveLength(1);
    expect(files.size).toBe(0);
    // Nothing was persisted, so no row can point at a missing file.
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('404s when the supplied sessionId belongs to another project', async () => {
    const { storage, put } = fakeStorage();
    const prisma = generatePrisma();
    prisma.planner_sessions.findFirst.mockResolvedValue(null);
    const generatePlan = jest.fn();
    const { service } = serviceWith(prisma, { generatePlan }, storage);

    await expect(
      service.generate('proj_1', SCOPE, {
        ...PREFS,
        sessionId: 'planner_not_mine',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Refused before spending anything on the model.
    expect(generatePlan).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it('reuses the supplied sessionId so a plan attaches to its chat thread', async () => {
    const { storage } = fakeStorage();
    const { service } = serviceWith(
      generatePrisma(),
      { generatePlan: jest.fn().mockResolvedValue(planWith([])) },
      storage,
    );

    const response = await service.generate('proj_1', SCOPE, {
      ...PREFS,
      sessionId: 'planner_existing',
    });

    expect(response.sessionId).toBe('planner_existing');
  });
});

describe('AiPlannerService.chat', () => {
  it('404s instead of writing into a session from another project', async () => {
    const { storage } = fakeStorage();
    const prisma = generatePrisma();
    prisma.planner_sessions.findFirst.mockResolvedValue(null);
    const chat = jest.fn();
    const { service } = serviceWith(prisma, { chat }, storage);

    await expect(
      service.chat('proj_1', SCOPE, {
        sessionId: 'planner_not_mine',
        message: 'hi',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.planner_messages.create).not.toHaveBeenCalled();
    expect(chat).not.toHaveBeenCalled();
  });
});

describe('AiPlannerService.openImage', () => {
  it('404s for an image whose session belongs to another project', async () => {
    const { storage, openRead } = fakeStorage();
    const { service, getAccessibleProject } = serviceWith(
      {
        planner_images: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'plimg_1',
            storage_key: 'planner/proj_other/s/plimg_1.png',
            content_type: 'image/png',
            bytes: 10,
            floor: 'Ground floor',
            drawing_type: 'floor-plan',
            planner_sessions: { project_id: 'proj_other' },
          }),
        },
      },
      {},
      storage,
    );

    await expect(
      service.openImage('proj_1', 'plimg_1', SCOPE),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Rejected on the ownership mismatch, before any project or disk lookup.
    expect(getAccessibleProject).not.toHaveBeenCalled();
    expect(openRead).not.toHaveBeenCalled();
  });

  it('404s for an unknown image id', async () => {
    const { storage } = fakeStorage();
    const { service } = serviceWith(
      { planner_images: { findFirst: jest.fn().mockResolvedValue(null) } },
      {},
      storage,
    );

    await expect(
      service.openImage('proj_1', 'plimg_missing', SCOPE),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns the stream with a download filename derived from the drawing', async () => {
    const { storage, files } = fakeStorage();
    await storage.put('planner/proj_1/s/plimg_1.png', Buffer.from('png'));
    const { service } = serviceWith(
      {
        planner_images: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'plimg_1',
            storage_key: 'planner/proj_1/s/plimg_1.png',
            content_type: 'image/png',
            bytes: 3,
            floor: 'Ground floor',
            drawing_type: 'floor-plan',
            planner_sessions: { project_id: 'proj_1' },
          }),
        },
      },
      {},
      storage,
    );

    const file = await service.openImage('proj_1', 'plimg_1', SCOPE);

    expect(file.contentType).toBe('image/png');
    expect(file.bytes).toBe(3);
    expect(file.filename).toBe('ground-floor-floor-plan.png');
    expect(files.size).toBe(1);
  });
});
