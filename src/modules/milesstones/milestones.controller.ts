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

import { PERMISSIONS } from 'src/common/constants/permissions';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { RequireProjectPermission } from 'src/common/decorators/project-permissions.decorator';
import type { AuthenticatedUser } from 'src/common/interfaces/authenticated-user.interface';
import { resolveProjectAccessScope } from 'src/infrastructure/authorization/project-access-scope';

import { CreateMilestonesDto } from './dto/create-milestones.dto';
import { UpdateMilestonesDto } from './dto/update-milestones.dto';
import { MilestonesService } from './milestones.service';

@ApiTags('milestones')
@Controller('projects/:projectId/milestones')
export class MilestonesController {
  constructor(
    private readonly milestonesService: MilestonesService,
  ) {}

  @Post()
  @RequireProjectPermission(PERMISSIONS.MILESTONE_EDIT)
  @ApiOperation({ summary: 'Create a milestone for a project' })
  create(
    @Param('projectId') projectId: string,
    @Body() dto: CreateMilestonesDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);

    return this.milestonesService.create(
      projectId,
      scope,
      dto,
      currentUser?.id,
    );
  }

  @Get()
  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  @ApiOperation({ summary: 'List milestones for a project' })
  findByProject(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);

    return this.milestonesService.findByProject(
      projectId,
      scope,
    );
  }

  @Get(':milestoneId')
  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  @ApiOperation({ summary: 'Get a milestone by ID' })
  findOne(
    @Param('projectId') projectId: string,
    @Param('milestoneId') milestoneId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);

    return this.milestonesService.findOne(
      projectId,
      milestoneId,
      scope,
    );
  }

  @Patch(':milestoneId')
  @RequireProjectPermission(PERMISSIONS.MILESTONE_EDIT)
  @ApiOperation({ summary: 'Update a milestone' })
  update(
    @Param('projectId') projectId: string,
    @Param('milestoneId') milestoneId: string,
    @Body() dto: UpdateMilestonesDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);

    return this.milestonesService.update(
      projectId,
      milestoneId,
      scope,
      dto,
      currentUser?.id,
    );
  }

  @Delete(':milestoneId')
  @RequireProjectPermission(PERMISSIONS.MILESTONE_EDIT)
  @ApiOperation({ summary: 'Delete a milestone' })
  remove(
    @Param('projectId') projectId: string,
    @Param('milestoneId') milestoneId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);

    return this.milestonesService.remove(
      projectId,
      milestoneId,
      scope,
      currentUser?.id,
    );
  }
}