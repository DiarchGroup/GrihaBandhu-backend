import { Readable } from 'node:stream';
import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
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
    floors: floorPlans.map((d) => d.floor),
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
  prisma.planner_jobs ??= { findFirst: jest.fn().mockResolvedValue(null) };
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
        $queryRaw: jest.fn().mockResolvedValue([]),
        planner_jobs: { findFirst: jest.fn().mockResolvedValue(null) },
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

  it('keeps the drawings of floors a floor-wise revision did not touch', async () => {
    const { storage } = fakeStorage();
    const prisma = generatePrisma();
    const deleteMany = jest.fn();
    const upsert = jest.fn();
    prisma.$transaction = jest.fn(async (fn: (tx: unknown) => Promise<void>) =>
      fn({
        $queryRaw: jest.fn().mockResolvedValue([]),
        planner_jobs: { findFirst: jest.fn().mockResolvedValue(null) },
        planner_sessions: { upsert },
        planner_images: { deleteMany, createMany: jest.fn() },
      }),
    );
    const generatePlan = jest.fn().mockResolvedValue(planWith([]));
    const { service } = serviceWith(prisma, { generatePlan }, storage);

    await service.generate('proj_1', SCOPE, {
      ...PREFS,
      sessionId: 'planner_existing',
      keepFloors: ['Ground floor'],
    });

    const kept = {
      session_id: 'planner_existing',
      floor: { notIn: ['Ground floor'] },
    };
    expect(deleteMany).toHaveBeenCalledWith({ where: kept });
    // The superseded-file sweep must skip the kept floors too, or their rows
    // would survive pointing at deleted bytes.
    expect(prisma.planner_images.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: kept }),
    );
    // A request-scoped instruction, never part of the stored preferences.
    const [[generateArg]] = generatePlan.mock.calls as unknown[][];
    expect(generateArg).not.toHaveProperty('keepFloors');
    const [[upsertArg]] = upsert.mock.calls as {
      update: { preferences_json: string };
    }[][];
    expect(upsertArg.update.preferences_json).not.toContain('keepFloors');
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

// Prisma double for the on-demand drawing path. `existingBase` is the floor's
// stored floor plan; omit it to model "no plan for this floor yet".
function drawingPrisma(existingBase?: { storage_key: string }) {
  const create = jest.fn();
  const del = jest.fn();
  const findImage = jest
    .fn()
    .mockImplementation(({ where }: { where: { drawing_type?: string } }) =>
      Promise.resolve(
        where.drawing_type === 'floor-plan' ? (existingBase ?? null) : null,
      ),
    );
  return {
    create,
    del,
    prisma: {
      planner_sessions: {
        findFirst: jest
          .fn()
          // assertSessionInProject, then the preferences read.
          .mockResolvedValueOnce({ id: 'planner_1' })
          .mockResolvedValueOnce({ preferences_json: JSON.stringify(PREFS) }),
      },
      planner_images: {
        findFirst: findImage,
      },
      $transaction: jest.fn(async (fn: (tx: unknown) => Promise<void>) =>
        fn({
          $queryRaw: jest.fn().mockResolvedValue([]),
          planner_jobs: { findFirst: jest.fn().mockResolvedValue(null) },
          planner_images: { findFirst: findImage, delete: del, create },
        }),
      ),
    },
  };
}

describe('AiPlannerService.addDrawing', () => {
  // The whole point of the on-demand path: an overlay EDITS the floor plan the
  // customer already has, so the stored PNG must reach the provider. Drawing it
  // from text instead would produce walls that disagree with the approved plan.
  it('feeds the stored floor plan to the provider when rendering an overlay', async () => {
    const { storage, files } = fakeStorage();
    const base = Buffer.from('base-plan-png');
    await storage.put('planner/proj_1/planner_1/base.png', base);

    const { prisma, create } = drawingPrisma({
      storage_key: 'planner/proj_1/planner_1/base.png',
    });
    const generateDrawing = jest
      .fn()
      .mockResolvedValue(Buffer.from('overlay-png').toString('base64'));
    const { service } = serviceWith(prisma, { generateDrawing }, storage);

    const drawing = await service.addDrawing('proj_1', SCOPE, {
      sessionId: 'planner_1',
      floor: 'Ground floor',
      drawingType: 'electrical',
    });

    expect(generateDrawing).toHaveBeenCalledWith(
      expect.objectContaining({ bhk: '3' }),
      'Ground floor',
      'electrical',
      base.toString('base64'),
    );
    expect(drawing.drawingType).toBe('electrical');
    // A URL reference, never pixels.
    expect(JSON.stringify(drawing)).not.toContain('overlay-png');
    expect(create).toHaveBeenCalled();
    expect(files.size).toBe(2);
  });

  it('refuses an overlay for a floor with no floor plan yet', async () => {
    const { storage, put } = fakeStorage();
    const { prisma } = drawingPrisma();
    const generateDrawing = jest.fn();
    const { service } = serviceWith(prisma, { generateDrawing }, storage);

    await expect(
      service.addDrawing('proj_1', SCOPE, {
        sessionId: 'planner_1',
        floor: 'First floor',
        drawingType: 'plumbing',
      }),
    ).rejects.toThrow(/Generate the floor plan for First floor/);

    expect(generateDrawing).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  // Floor plans and elevations draw from text, so no base is required — and
  // requiring one would make a failed floor unrecoverable.
  it('renders a floor plan with no base and replaces the previous file', async () => {
    const { storage, removed } = fakeStorage();
    await storage.put('planner/proj_1/planner_1/old.png', Buffer.from('old'));

    const { prisma, del } = drawingPrisma({
      storage_key: 'planner/proj_1/planner_1/old.png',
    });
    // findFirst is consulted for the replace lookup too, so the old row is found.
    prisma.planner_images.findFirst.mockResolvedValue({
      id: 'plimg_old',
      storage_key: 'planner/proj_1/planner_1/old.png',
      sort_order: 2,
    });

    const generateDrawing = jest
      .fn()
      .mockResolvedValue(Buffer.from('new-plan').toString('base64'));
    const { service } = serviceWith(prisma, { generateDrawing }, storage);

    const drawing = await service.addDrawing('proj_1', SCOPE, {
      sessionId: 'planner_1',
      floor: 'Ground floor',
      drawingType: 'floor-plan',
    });

    expect(generateDrawing).toHaveBeenCalledWith(
      expect.anything(),
      'Ground floor',
      'floor-plan',
      null,
    );
    expect(del).toHaveBeenCalledWith({ where: { id: 'plimg_old' } });
    // Old bytes dropped only after the row swap committed.
    expect(removed).toEqual(['planner/proj_1/planner_1/old.png']);
    expect(drawing.drawingType).toBe('floor-plan');
  });
});

// A chat-only session stores preferences_json === '{}'. That parses to a valid
// object, so it slips past an object-ness check and then dies deep inside
// normalize() on an undefined field — a 500 for what is a bad request.
it('rejects a chat-only session (preferences_json "{}") with a 400, not a crash', async () => {
  const { storage } = fakeStorage();
  const prisma = {
    planner_sessions: {
      findFirst: jest
        .fn()
        .mockResolvedValueOnce({ id: 'planner_chat' })
        .mockResolvedValueOnce({ preferences_json: '{}' }),
    },
    planner_images: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  };
  const generateDrawing = jest.fn();
  const { service } = serviceWith(prisma, { generateDrawing }, storage);

  await expect(
    service.addDrawing('proj_1', SCOPE, {
      sessionId: 'planner_chat',
      floor: 'Ground floor',
      drawingType: 'electrical',
    }),
  ).rejects.toThrow(/no saved plan to draw from/);

  expect(generateDrawing).not.toHaveBeenCalled();
});

describe('legacy mutation protection during durable work', () => {
  it('rejects a legacy generation before the provider when this session has unfinished work', async () => {
    const prisma = generatePrisma();
    const generatePlan = jest.fn().mockResolvedValue(planWith([]));
    const { service } = serviceWith(
      {
        ...prisma,
        planner_jobs: {
          findFirst: jest.fn().mockResolvedValue({ id: 'queued' }),
        },
      },
      { generatePlan },
      fakeStorage().storage,
    );
    await expect(
      service.generate('proj_1', SCOPE, {
        ...PREFS,
        sessionId: 'planner_existing',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(generatePlan).not.toHaveBeenCalled();
  });
  it('fences legacy output if a durable job was enqueued after the provider began', async () => {
    const prisma = generatePrisma();
    const upsert = jest.fn();
    prisma.$transaction = jest.fn(async (fn: (tx: unknown) => Promise<void>) =>
      fn({
        $queryRaw: jest.fn().mockResolvedValue([]),
        planner_jobs: {
          findFirst: jest.fn().mockResolvedValue({ id: 'new-job' }),
        },
        planner_sessions: { upsert },
        planner_images: { deleteMany: jest.fn(), createMany: jest.fn() },
      }),
    );
    const generatePlan = jest.fn().mockResolvedValue(planWith([]));
    const { service } = serviceWith(
      prisma,
      { generatePlan },
      fakeStorage().storage,
    );
    await expect(
      service.generate('proj_1', SCOPE, {
        ...PREFS,
        sessionId: 'planner_existing',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(generatePlan).toHaveBeenCalledTimes(1);
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe('generation cleanup after uncertain persistence', () => {
  const drawing = {
    floor: 'Ground floor',
    drawingType: 'floor-plan' as const,
    imageBase64: 'AAAA',
  };
  it('removes staged bytes only after confirming no image row was committed', async () => {
    const prisma = generatePrisma();
    prisma.$transaction.mockRejectedValueOnce(
      new Error('transaction rolled back'),
    );
    const fake = fakeStorage();
    const { service } = serviceWith(
      prisma,
      { generatePlan: jest.fn().mockResolvedValue(planWith([drawing])) },
      fake.storage,
    );
    await expect(service.generate('proj_1', SCOPE, PREFS)).rejects.toThrow(
      'transaction rolled back',
    );
    expect(fake.files.size).toBe(0);
    expect(fake.removed).toHaveLength(1);
  });
  it('preserves a referenced image after a lost commit acknowledgement', async () => {
    const prisma = generatePrisma();
    prisma.$transaction.mockRejectedValueOnce(
      new Error('commit acknowledgement lost'),
    );
    const fake = fakeStorage();
    prisma.planner_images.findMany.mockImplementation(() =>
      Promise.resolve(
        [...fake.files.keys()].map((storage_key) => ({ storage_key })),
      ),
    );
    const { service } = serviceWith(
      prisma,
      { generatePlan: jest.fn().mockResolvedValue(planWith([drawing])) },
      fake.storage,
    );
    await expect(service.generate('proj_1', SCOPE, PREFS)).rejects.toThrow(
      'commit acknowledgement lost',
    );
    expect(fake.files.size).toBe(1);
    expect(fake.removed).toHaveLength(0);
  });
  it('defers cleanup when the database cannot confirm publication', async () => {
    const prisma = generatePrisma();
    prisma.$transaction.mockRejectedValueOnce(new Error('connection lost'));
    prisma.planner_images.findMany.mockRejectedValueOnce(
      new Error('still unavailable'),
    );
    const fake = fakeStorage();
    const { service } = serviceWith(
      prisma,
      { generatePlan: jest.fn().mockResolvedValue(planWith([drawing])) },
      fake.storage,
    );
    await expect(service.generate('proj_1', SCOPE, PREFS)).rejects.toThrow(
      'connection lost',
    );
    expect(fake.files.size).toBe(1);
    expect(fake.removed).toHaveLength(0);
  });
});

it('restores the latest bounded message window in deterministic chronological order', async () => {
  const findMany = jest.fn().mockResolvedValue([
    { id: 'm3', sender: 'bot', message: 'Latest', created_at: 'same-time' },
    { id: 'm2', sender: 'user', message: 'Recent', created_at: 'same-time' },
  ]);
  const { service } = serviceWith(
    {
      planner_sessions: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'session',
          project_id: 'proj_1',
          preferences_json: '{}',
          result_json: '{}',
          created_at: 'same-time',
        }),
      },
      planner_images: { findMany: jest.fn().mockResolvedValue([]) },
      planner_messages: { findMany },
    },
    {},
    fakeStorage().storage,
  );
  const detail = await service.getSession('proj_1', 'session', SCOPE);
  expect(findMany).toHaveBeenCalledWith({
    where: { session_id: 'session' },
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    take: 201,
  });
  expect(detail.messages.map((message) => message.id)).toEqual(['m2', 'm3']);
});

describe('AiPlannerService.getFeasibility', () => {
  function withSession(session: unknown) {
    const findFirst = jest.fn().mockResolvedValue(session);
    const { service } = serviceWith(
      { planner_sessions: { findFirst } },
      {},
      fakeStorage().storage,
    );
    return { service, findFirst };
  }

  it('builds the report from the stored plan and preferences, scoped to the project', async () => {
    const { service, findFirst } = withSession({
      id: 'session',
      preferences_json: JSON.stringify({ ...PREFS, plotSize: '30x40' }),
      result_json: JSON.stringify({
        ...planWith([]),
        rooms: [
          { name: 'Living room', size: '16x18 ft', floor: 'Ground floor' },
          { name: 'Bathroom', size: '6x8 ft', floor: 'Ground floor' },
        ],
        floors: ['Ground floor'],
      }),
    });

    const report = await service.getFeasibility('proj_1', 'session', SCOPE);

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'session', project_id: 'proj_1' },
      }),
    );
    expect(report.sessionId).toBe('session');
    expect(report.plot).toMatchObject({ areaSqft: 1200, assumed: false });
    expect(report.totals.carpetAreaSqft).toBe(336);
    expect(report.verdict).toBe('feasible');
  });

  it('404s for a session outside the project', async () => {
    const { service } = withSession(null);
    await expect(
      service.getFeasibility('proj_1', 'missing', SCOPE),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('409s for a chat-only session with no plan', async () => {
    const { service } = withSession({
      id: 'session',
      preferences_json: '{}',
      result_json: '{}',
    });
    await expect(
      service.getFeasibility('proj_1', 'session', SCOPE),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
