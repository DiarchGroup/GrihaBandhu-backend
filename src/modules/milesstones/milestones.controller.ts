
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
import { RequireOrgPermission } from 'src/common/decorators/org-permissions.decorator';
import type { AuthenticatedUser } from 'src/common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from 'src/common/utils/require-organization-id';

import { CreateMilestonesDto } from './dto/create-milestones.dto';
import { UpdateMilestonesDto } from './dto/update-milestones.dto';
import { MilestonesService } from './milestones.service';

@ApiTags('milestones')
@Controller('projects/:projectId/milestones')
export class MilestonesController {
  constructor(
    private readonly milestonesService: MilestonesService,
  ) {}

  // CREATE MILESTONE
  @Post()
  @RequireOrgPermission(PERMISSIONS.PROJECT_EDIT)
  @ApiOperation({
    summary: 'Create a milestone (Organization Admin)',
  })
  create(
    @Param('projectId') projectId: string,
    @Body() dto: CreateMilestonesDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);

    return this.milestonesService.create(
      projectId,
      dto,
      organizationId,
      currentUser?.id,
    );
  }

  // GET ALL MILESTONES FOR A PROJECT
  @Get()
  @ApiOperation({
    summary: 'List milestones for a project',
  })
  findByProject(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);

    return this.milestonesService.findByProject(
      projectId,
      organizationId,
    );
  }

  // GET ONE MILESTONE BY ID
  @Get(':milestoneId')
  @ApiOperation({
    summary: 'Get a milestone by ID',
  })
  findOne(
    @Param('projectId') projectId: string,
    @Param('milestoneId') milestoneId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);

    return this.milestonesService.findOne(
      projectId,
      milestoneId,
      organizationId,
    );
  }

  // UPDATE MILESTONE
  @Patch(':milestoneId')
  @RequireOrgPermission(PERMISSIONS.PROJECT_EDIT)
  @ApiOperation({
    summary: 'Update a milestone (Organization Admin)',
  })
  update(
    @Param('projectId') projectId: string,
    @Param('milestoneId') milestoneId: string,
    @Body() dto: UpdateMilestonesDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);

    return this.milestonesService.update(
      projectId,
      milestoneId,
      organizationId,
      dto,
      currentUser?.id,
    );
  }

  // DELETE MILESTONE
  @Delete(':milestoneId')
  @RequireOrgPermission(PERMISSIONS.PROJECT_EDIT)
  @ApiOperation({
    summary: 'Delete a milestone (Organization Admin)',
  })
  remove(
    @Param('projectId') projectId: string,
    @Param('milestoneId') milestoneId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);

    return this.milestonesService.remove(
      projectId,
      milestoneId,
      organizationId,
      currentUser?.id,
    );
  }
}