import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { AiPlannerService } from './ai-planner.service';
import { PlannerChatDto } from './dto/planner-chat.dto';
import { PlannerPreferencesDto } from './dto/planner-preferences.dto';

@ApiTags('ai-planner')
@Controller('projects/:projectId/ai-planner')
export class AiPlannerController {
  constructor(private readonly aiPlannerService: AiPlannerService) {}

  // No @RequireProjectPermission here — the old repo only required an
  // authenticated user (requireUser()) for both planner routes, with no
  // permission check. Matching that exactly.
  @Post('chat')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send a message to the AI planner' })
  chat(
    @Param('projectId') projectId: string,
    @Body() dto: PlannerChatDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.aiPlannerService.chat(projectId, organizationId, dto);
  }

  @Post('generate')
  @HttpCode(201)
  @ApiOperation({ summary: 'Generate a home plan concept from preferences' })
  generate(
    @Param('projectId') projectId: string,
    @Body() dto: PlannerPreferencesDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.aiPlannerService.generate(projectId, organizationId, dto);
  }
}
