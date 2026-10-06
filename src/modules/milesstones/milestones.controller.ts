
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
@Controller('milestones')
export class MilestonesController {
  constructor(
    private readonly milestonesService: MilestonesService,
  ) {}

  @Get()
  @ApiOperation({
    summary: "List the caller's organization's milestones",
  })
  findAll(
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);

    return this.milestonesService.findAll(organizationId);
  }

  @RequireOrgPermission(PERMISSIONS.PROJECT_EDIT)
  @Post()
  @ApiOperation({
    summary: 'Create a milestone (Organization Admin)',
  })
  create(
    @Body() dto: CreateMilestonesDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);

    return this.milestonesService.create(
      dto,
      organizationId,
      currentUser?.id,
    );
  }

  @Get('project/:projectId')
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

  @Get(':milestoneId')
  @ApiOperation({
    summary: 'Get a milestone by id',
  })
  findOne(
    @Param('milestoneId') milestoneId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);

    return this.milestonesService.findOne(
      milestoneId,
      organizationId,
    );
  }

  @RequireOrgPermission(PERMISSIONS.PROJECT_EDIT)
  @Patch(':milestoneId')
  @ApiOperation({
    summary: 'Update a milestone (Organization Admin)',
  })
  update(
    @Param('milestoneId') milestoneId: string,
    @Body() dto: UpdateMilestonesDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);

    return this.milestonesService.update(
      milestoneId,
      organizationId,
      dto,
      currentUser?.id,
    );
  }

  @RequireOrgPermission(PERMISSIONS.PROJECT_EDIT)
  @Delete(':milestoneId')
  @ApiOperation({
    summary: 'Delete a milestone (Organization Admin)',
  })
  remove(
    @Param('milestoneId') milestoneId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);

    return this.milestonesService.remove(
      milestoneId,
      organizationId,
      currentUser?.id,
    );
  }
}
