import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { AddProjectMemberByEmailDto } from './dto/add-project-member-by-email.dto';
import { AddProjectMemberDto } from './dto/add-project-member.dto';
import { UpdateProjectMemberDto } from './dto/update-project-member.dto';
import { ProjectMembersService } from './project-members.service';

@ApiTags('project-members')
@Controller('projects/:projectId/members')
export class ProjectMembersController {
  constructor(private readonly projectMembersService: ProjectMembersService) {}

  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  @Get()
  @ApiOperation({ summary: "List a project's active role assignments" })
  list(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.projectMembersService.list(projectId, scope);
  }

  @RequireProjectPermission(PERMISSIONS.USER_MANAGE)
  @Post()
  @ApiOperation({
    summary: 'Assign an existing organization member a project role',
  })
  add(
    @Param('projectId') projectId: string,
    @Body() dto: AddProjectMemberDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.projectMembersService.add(
      projectId,
      scope,
      dto,
      currentUser?.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.USER_MANAGE)
  @Post('by-email')
  @ApiOperation({
    summary:
      'Assign a member to a project by email, creating an invite if needed',
  })
  addByEmail(
    @Param('projectId') projectId: string,
    @Body() dto: AddProjectMemberByEmailDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.projectMembersService.addByEmail(
      projectId,
      scope,
      dto,
      currentUser?.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.USER_MANAGE)
  @Patch(':userId')
  @ApiOperation({ summary: "Change a member's project role" })
  update(
    @Param('projectId') projectId: string,
    @Param('userId') userId: string,
    @Body() dto: UpdateProjectMemberDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.projectMembersService.update(
      projectId,
      scope,
      userId,
      dto,
      currentUser?.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.USER_MANAGE)
  @Delete(':userId')
  @ApiOperation({ summary: "Revoke a member's project role" })
  remove(
    @Param('projectId') projectId: string,
    @Param('userId') userId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.projectMembersService.remove(
      projectId,
      scope,
      userId,
      currentUser?.id,
    );
  }
}
