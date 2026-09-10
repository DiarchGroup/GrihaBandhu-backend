import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Prisma } from '../../generated/prisma/client';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type {
  EndSessionDto,
  SessionActivityDto,
  StartSessionDto,
} from './user-action.dto';

@Injectable()
export class UserActionService {
  constructor(private readonly prisma: PrismaService) {}

  private normalizeEventType(value?: string, fallback = 'session_start') {
    return value?.trim() || fallback;
  }

  private async resolveSession(
    currentUser: AuthenticatedUser,
    sessionId?: string,
  ) {
    const session = sessionId
      ? await this.prisma.user_sessions.findUnique({
          where: { id: sessionId },
        })
      : await this.prisma.user_sessions.findFirst({
          where: {
            user_id: currentUser.id,
            is_active: true,
          },
          orderBy: {
            last_activity_at: 'desc',
          },
        });

    if (!session) {
      throw new NotFoundException('No active user session was found');
    }

    if (session.user_id !== currentUser.id) {
      throw new BadRequestException(
        'This session does not belong to the current user',
      );
    }

    return session;
  }

  async startSession(currentUser: AuthenticatedUser, dto: StartSessionDto) {
    const sessionId = dto.sessionId ?? randomUUID();
    const eventType = this.normalizeEventType(dto.eventType, 'session_start');
    const organizationId = dto.organizationId ?? currentUser.organizationId;
    const session = await this.prisma.user_sessions.create({
      data: {
        id: sessionId,
        user_id: currentUser.id,
        organization_id: organizationId ?? null,
        project_id: dto.projectId ?? null,
        is_active: true,
        session_started_at: new Date(),
        last_activity_at: new Date(),
        last_page: dto.pagePath ?? null,
        last_module: dto.moduleName ?? null,
        last_event_type: eventType,
        last_event_name:
          dto.eventName ?? dto.featureName ?? dto.actionName ?? eventType,
        user_agent: dto.userAgent ?? null,
        ip_address: dto.ipAddress ?? null,
      },
    });

    const metadata =
      dto.metadata && Object.keys(dto.metadata).length > 0
        ? (dto.metadata as Prisma.InputJsonValue)
        : undefined;

    await this.prisma.user_activity_events.create({
      data: {
        id: randomUUID(),
        session_id: session.id,
        user_id: currentUser.id,
        organization_id: organizationId ?? null,
        project_id: dto.projectId ?? null,
        event_type: eventType,
        event_category: 'session',
        page_path: dto.pagePath ?? null,
        module_name: dto.moduleName ?? null,
        feature_name: dto.featureName ?? null,
        action_name: dto.actionName ?? eventType,
        metadata,
      },
    });

    return {
      sessionId: session.id,
      isActive: session.is_active,
      projectId: session.project_id,
      lastPage: session.last_page,
      lastModule: session.last_module,
      lastEventType: session.last_event_type,
      lastEventName: session.last_event_name,
      lastActivityAt: session.last_activity_at,
    };
  }

  async updateSessionActivity(
    currentUser: AuthenticatedUser,
    dto: SessionActivityDto,
  ) {
    const session = await this.resolveSession(currentUser, dto.sessionId);
    const eventType = this.normalizeEventType(dto.eventType, 'page_view');
    const organizationId =
      dto.organizationId ??
      currentUser.organizationId ??
      session.organization_id;

    const updated = await this.prisma.user_sessions.update({
      where: { id: session.id },
      data: {
        organization_id: organizationId ?? null,
        project_id: dto.projectId ?? session.project_id,
        last_activity_at: new Date(),
        last_page: dto.pagePath ?? session.last_page,
        last_module: dto.moduleName ?? session.last_module,
        last_event_type: eventType,
        last_event_name: dto.featureName ?? dto.actionName ?? eventType,
        is_active: true,
      },
    });

    const metadata =
      dto.metadata && Object.keys(dto.metadata).length > 0
        ? (dto.metadata as Prisma.InputJsonValue)
        : undefined;

    await this.prisma.user_activity_events.create({
      data: {
        id: randomUUID(),
        session_id: session.id,
        user_id: currentUser.id,
        organization_id: organizationId ?? null,
        project_id: dto.projectId ?? session.project_id,
        event_type: eventType,
        event_category: dto.eventCategory ?? 'feature_usage',
        page_path: dto.pagePath ?? updated.last_page ?? null,
        module_name: dto.moduleName ?? updated.last_module ?? null,
        feature_name: dto.featureName ?? null,
        action_name: dto.actionName ?? eventType,
        resource_type: dto.resourceType ?? null,
        resource_id: dto.resourceId ?? null,
        metadata,
      },
    });

    return {
      sessionId: updated.id,
      isActive: updated.is_active,
      lastPage: updated.last_page,
      lastModule: updated.last_module,
      lastEventType: updated.last_event_type,
      lastEventName: updated.last_event_name,
      lastActivityAt: updated.last_activity_at,
    };
  }

  async endSession(currentUser: AuthenticatedUser, dto: EndSessionDto = {}) {
    const session = await this.resolveSession(currentUser, dto.sessionId);
    const ended = await this.prisma.user_sessions.update({
      where: { id: session.id },
      data: {
        is_active: false,
        session_ended_at: new Date(),
        ended_reason: dto.reason ?? 'logout',
        last_activity_at: new Date(),
      },
    });

    return {
      sessionId: ended.id,
      endedAt: ended.session_ended_at,
      reason: ended.ended_reason,
      isActive: ended.is_active,
    };
  }

  async getCurrentUserSummary(currentUser: AuthenticatedUser) {
    const activeSession = await this.prisma.user_sessions.findFirst({
      where: {
        user_id: currentUser.id,
        is_active: true,
      },
      orderBy: {
        last_activity_at: 'desc',
      },
    });

    const [totalSessions, totalEvents] = await Promise.all([
      this.prisma.user_sessions.count({
        where: { user_id: currentUser.id },
      }),
      this.prisma.user_activity_events.count({
        where: { user_id: currentUser.id },
      }),
    ]);

    return {
      totalSessions,
      totalEvents,
      activeSessionId: activeSession?.id ?? null,
      lastPage: activeSession?.last_page ?? null,
      lastModule: activeSession?.last_module ?? null,
      lastEventType: activeSession?.last_event_type ?? null,
      lastEventName: activeSession?.last_event_name ?? null,
      lastActivityAt: activeSession?.last_activity_at ?? null,
    };
  }
}
