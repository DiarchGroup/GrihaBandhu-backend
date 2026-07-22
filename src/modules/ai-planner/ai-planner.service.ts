import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AI_PROVIDER } from '../../infrastructure/ai/ai-provider.interface';
import type {
  AiProvider,
  PlannerChatHistoryEntry,
} from '../../infrastructure/ai/ai-provider.interface';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { PlannerChatDto } from './dto/planner-chat.dto';
import { PlannerPreferencesDto } from './dto/planner-preferences.dto';

@Injectable()
export class AiPlannerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    @Inject(AI_PROVIDER) private readonly aiProvider: AiProvider,
  ) {}

  async chat(
    projectId: string,
    scope: ProjectAccessScope,
    dto: PlannerChatDto,
  ) {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    const sessionId =
      dto.sessionId ??
      (await this.createSession(
        projectId,
        {},
        {
          summary: 'Ad-hoc planner chat',
        },
      ));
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
  ) {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    const result = await this.aiProvider.generatePlan(dto);

    // Base64 drawings can be megabytes each — persist only lightweight metadata,
    // not the pixels. Images are returned in the HTTP response instead.
    const { floorPlans, ...persistable } = result;
    const sessionId = await this.createSession(projectId, dto, {
      ...persistable,
      floorPlans: floorPlans.map(({ floor, drawingType }) => ({
        floor,
        drawingType,
      })),
    });
    await this.saveMessage(sessionId, 'bot', result.summary);

    return { sessionId, result };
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
      take: 8,
      select: { sender: true, message: true },
    });
    return rows.reverse().map((row) => ({
      sender: row.sender === 'user' ? 'user' : 'bot',
      message: row.message,
    }));
  }
}
