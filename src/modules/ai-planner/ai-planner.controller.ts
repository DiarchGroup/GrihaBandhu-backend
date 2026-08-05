import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiOperation,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { AiPlannerService } from './ai-planner.service';
import { ListPlannerSessionsDto } from './dto/list-planner-sessions.dto';
import { PlannerChatDto } from './dto/planner-chat.dto';
import { PlannerPreferencesDto } from './dto/planner-preferences.dto';

@ApiTags('ai-planner')
@Controller('projects/:projectId/ai-planner')
export class AiPlannerController {
  constructor(private readonly aiPlannerService: AiPlannerService) {}

  // No @RequireProjectPermission here — the old repo only required an
  // authenticated user (requireUser()) for both planner routes, with no
  // permission check. Matching that exactly.
  //
  // The same applies to the read routes below: gating only the image route
  // would let a user generate a plan they then cannot view. If planner
  // permissions are wanted, all routes here change together.
  @Post('chat')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send a message to the AI planner' })
  chat(
    @Param('projectId') projectId: string,
    @Body() dto: PlannerChatDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.aiPlannerService.chat(projectId, scope, dto);
  }

  @Post('generate')
  @HttpCode(201)
  @ApiOperation({
    summary: 'Generate a home plan concept from preferences',
    description:
      'Long-running: the agent renders one drawing per floor × drawing type, each with a 60s timeout. Drawings are returned as URLs, not inline bytes.',
  })
  generate(
    @Param('projectId') projectId: string,
    @Body() dto: PlannerPreferencesDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.aiPlannerService.generate(
      projectId,
      scope,
      dto,
      currentUser?.id,
    );
  }

  @Get('sessions')
  @ApiOperation({ summary: 'List planner sessions for a project' })
  listSessions(
    @Param('projectId') projectId: string,
    @Query() query: ListPlannerSessionsDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.aiPlannerService.listSessions(projectId, scope, query);
  }

  @Get('sessions/:sessionId')
  @ApiOperation({
    summary: 'Get one planner session with its plan, drawings and transcript',
    description: `Messages are capped at the 200 oldest. Sessions created before drawings were persisted return an empty floorPlans array.`,
  })
  getSession(
    @Param('projectId') projectId: string,
    @Param('sessionId') sessionId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.aiPlannerService.getSession(projectId, sessionId, scope);
  }

  // Bytes for a given image id never change (regenerating mints new ids), so
  // this can be cached indefinitely. `private` keeps shared proxies out of
  // authenticated bytes; Vary: Cookie covers anything that ignores `private`.
  @Get('images/:imageId')
  @Header('Cache-Control', 'private, max-age=31536000, immutable')
  @Header('Vary', 'Cookie')
  @ApiOperation({ summary: 'Download a generated planner drawing' })
  @ApiProduces('image/png')
  @ApiResponse({
    status: 404,
    description:
      'Unknown id, an image belonging to another project, or a project outside the caller’s scope — all answer 404 so ids stay unenumerable.',
  })
  async getImage(
    @Param('projectId') projectId: string,
    @Param('imageId') imageId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ): Promise<StreamableFile> {
    const scope = resolveProjectAccessScope(currentUser);
    const file = await this.aiPlannerService.openImage(
      projectId,
      imageId,
      scope,
    );

    return new StreamableFile(file.stream, {
      type: file.contentType,
      length: file.bytes,
      disposition: `inline; filename="${file.filename}"`,
    });
  }
}
