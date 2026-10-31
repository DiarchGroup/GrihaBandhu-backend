import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { EffectiveAccessResolver } from '../../infrastructure/authorization/effective-access-resolver.service';
import { UserActionService } from './user-action.service';

function makeService(overrides: Record<string, unknown>) {
  const prisma = {
    users: {
      findUnique: jest.fn().mockResolvedValue({ analytics_enabled: true }),
    },
    $queryRaw: jest.fn(),
    ...overrides,
  };
  const transactional = {
    ...prisma,
    $transaction: (work: (tx: unknown) => unknown) => work(prisma),
  };
  return new UserActionService(
    transactional as unknown as PrismaService,
    {
      getAccessibleProject: jest
        .fn()
        .mockResolvedValue({ organization_id: 'org_123' }),
    } as unknown as ProjectAccessResolver,
    {
      hasProjectPermission: jest.fn().mockResolvedValue(true),
    } as unknown as EffectiveAccessResolver,
  );
}

describe('UserActionService', () => {
  const currentUser = {
    id: 'user_123',
    email: 'user@example.com',
    roles: [],
    orgRoles: [],
    orgPermissions: [],
    isPlatformAdmin: false,
    organizationId: 'org_123',
  };

  it('creates a new session and logs the session_start event', async () => {
    const create = jest.fn() as jest.MockedFunction<() => Promise<unknown>>;
    create.mockResolvedValue({
      id: 'sess_1',
      session_started_at: new Date('2026-01-01T00:00:00Z'),
      last_activity_at: new Date('2026-01-01T00:00:00Z'),
      project_id: 'proj_123',
      organization_id: 'org_123',
      last_page: '/projects',
      last_module: 'projects',
      last_event_type: 'session_start',
      last_event_name: 'session_start',
    });
    const createEvent = jest.fn() as jest.MockedFunction<
      () => Promise<unknown>
    >;
    createEvent.mockResolvedValue({
      id: 'evt_1',
      event_type: 'session_start',
      created_at: new Date('2026-01-01T00:00:00Z'),
    });

    const service = makeService({
      user_sessions: {
        create,
        update: jest.fn() as jest.MockedFunction<() => Promise<unknown>>,
        findUnique: jest.fn() as jest.MockedFunction<() => Promise<unknown>>,
        findFirst: jest.fn() as jest.MockedFunction<() => Promise<unknown>>,
        updateMany: jest.fn() as jest.MockedFunction<() => Promise<unknown>>,
      },
      user_activity_events: { create: createEvent },
    });

    const result = await service.startSession(currentUser, {
      pagePath: '/projects',
      moduleName: 'projects',
      projectId: 'proj_123',
      metadata: { source: 'login' },
    });

    const expectedSessionStartData = expect.objectContaining({
      user_id: 'user_123',
      organization_id: 'org_123',
      project_id: 'proj_123',
    }) as Record<string, unknown>;
    const expectedSessionEventData = expect.objectContaining({
      event_type: 'session_start',
      user_id: 'user_123',
    }) as Record<string, unknown>;

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expectedSessionStartData,
      }),
    );
    expect(createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expectedSessionEventData,
      }),
    );
    expect(result.sessionId).toBe('sess_1');
  });

  it('updates the current session and records a page view event', async () => {
    const findUnique = jest.fn() as jest.MockedFunction<() => Promise<unknown>>;
    findUnique.mockResolvedValue({
      id: 'sess_1',
      user_id: 'user_123',
      project_id: 'proj_123',
      organization_id: 'org_123',
      last_page: '/projects',
      last_module: 'projects',
      last_activity_at: new Date('2026-01-01T00:00:00Z'),
      is_active: true,
      session_ended_at: null,
      ended_reason: null,
    });
    const update = jest.fn() as jest.MockedFunction<() => Promise<unknown>>;
    update.mockResolvedValue({});
    const createEvent = jest.fn() as jest.MockedFunction<
      () => Promise<unknown>
    >;
    createEvent.mockResolvedValue({
      id: 'evt_2',
      event_type: 'page_view',
      created_at: new Date('2026-01-01T00:01:00Z'),
    });

    const service = makeService({
      user_sessions: { findUnique, update },
      user_activity_events: { create: createEvent },
    });

    await service.updateSessionActivity(currentUser, {
      sessionId: 'sess_1',
      eventType: 'page_view',
      pagePath: '/projects/overview',
      moduleName: 'projects',
      projectId: 'proj_123',
    });

    const expectedPageViewData = expect.objectContaining({
      event_type: 'page_view',
      page_path: '/projects/overview',
      module_name: 'projects',
    }) as Record<string, unknown>;

    expect(update).toHaveBeenCalled();
    expect(createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expectedPageViewData,
      }),
    );
  });

  it('rejects an invalid session for another user', async () => {
    const findUnique = jest.fn() as jest.MockedFunction<() => Promise<unknown>>;
    findUnique.mockResolvedValue({
      id: 'sess_1',
      user_id: 'other_user',
    });

    const service = makeService({
      user_sessions: { findUnique },
      user_activity_events: {
        create: jest.fn() as jest.MockedFunction<() => Promise<unknown>>,
      },
    });

    await expect(
      service.updateSessionActivity(currentUser, {
        sessionId: 'sess_1',
        eventType: 'feature_used',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('gets the latest user summary from session and events', async () => {
    const findFirstSession = jest.fn() as jest.MockedFunction<
      () => Promise<unknown>
    >;
    findFirstSession.mockResolvedValue({
      session_started_at: new Date('2026-01-01T00:00:00Z'),
      last_activity_at: new Date('2026-01-01T00:05:00Z'),
      last_page: '/projects',
      last_module: 'projects',
      last_event_name: 'feature_used',
      is_active: true,
      id: 'sess_1',
    });
    const sessionCount = jest.fn() as jest.MockedFunction<
      () => Promise<number>
    >;
    sessionCount.mockResolvedValue(3);
    const activityFindFirst = jest.fn() as jest.MockedFunction<
      () => Promise<unknown>
    >;
    activityFindFirst.mockResolvedValue({
      page_path: '/projects',
      module_name: 'projects',
      action_name: 'feature_used',
    });
    const activityCount = jest.fn() as jest.MockedFunction<
      () => Promise<number>
    >;
    activityCount.mockResolvedValue(9);

    const service = makeService({
      user_sessions: {
        findFirst: findFirstSession,
        count: sessionCount,
      },
      user_activity_events: {
        findFirst: activityFindFirst,
        count: activityCount,
      },
    });

    const summary = await service.getCurrentUserSummary(currentUser);

    expect(summary.totalSessions).toBe(3);
    expect(summary.totalEvents).toBe(9);
    expect(summary.lastPage).toBe('/projects');
    expect(summary.lastModule).toBe('projects');
  });

  it('throws when no active session exists for a user', async () => {
    const findUnique = jest.fn() as jest.MockedFunction<() => Promise<unknown>>;
    findUnique.mockResolvedValue(null);

    const service = makeService({
      user_sessions: {
        findUnique,
        findFirst: jest.fn() as jest.MockedFunction<() => Promise<unknown>>,
      },
      user_activity_events: {
        create: jest.fn() as jest.MockedFunction<() => Promise<unknown>>,
      },
    });

    await expect(
      service.updateSessionActivity(currentUser, {
        eventType: 'page_view',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it('never reactivates an ended activity session', async () => {
    const update = jest.fn();
    const createEvent = jest.fn();
    const service = makeService({
      user_sessions: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ended',
          user_id: currentUser.id,
          is_active: false,
          session_ended_at: new Date(),
        }),
        update,
      },
      user_activity_events: { create: createEvent },
    });
    await expect(
      service.updateSessionActivity(currentUser, {
        sessionId: 'ended',
        eventType: 'page_view',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
    expect(createEvent).not.toHaveBeenCalled();
  });
  it('does not reuse an ended client-supplied start identifier', async () => {
    const create = jest.fn();
    const service = makeService({
      user_sessions: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ended',
          user_id: currentUser.id,
          is_active: false,
          session_ended_at: new Date(),
        }),
        create,
      },
    });
    await expect(
      service.startSession(currentUser, { sessionId: 'ended' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
  });
  it('ends a session idempotently without changing its already recorded end time', async () => {
    const endedAt = new Date('2026-10-01T12:00:00Z');
    const update = jest.fn();
    const service = makeService({
      user_sessions: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ended',
          user_id: currentUser.id,
          is_active: false,
          session_ended_at: endedAt,
          ended_reason: 'logout',
        }),
        update,
      },
    });
    await expect(
      service.endSession(currentUser, {
        sessionId: 'ended',
        reason: 'window_close',
      }),
    ).resolves.toEqual({
      sessionId: 'ended',
      endedAt,
      reason: 'logout',
      isActive: false,
    });
    expect(update).not.toHaveBeenCalled();
  });
  it('does not rewrite optional history after persisted opt-out', async () => {
    const update = jest.fn();
    const findUnique = jest.fn();
    const service = makeService({
      users: {
        findUnique: jest.fn().mockResolvedValue({ analytics_enabled: false }),
      },
      user_sessions: { findUnique, update },
    });
    await expect(
      service.endSession(currentUser, { sessionId: 'existing' }),
    ).resolves.toEqual({ tracking: false, sessionId: null });
    expect(findUnique).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});
