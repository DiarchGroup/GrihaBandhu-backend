import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { AddEstimateItemDto } from './dto/add-estimate-item.dto';
import { EstimatesService } from './estimates.service';

@ApiTags('estimates')
@Controller('projects/:projectId/estimates')
export class EstimatesController {
  constructor(private readonly estimatesService: EstimatesService) {}

  @RequireProjectPermission(PERMISSIONS.BOQ_CREATE_ESTIMATE)
  @Post()
  @ApiOperation({ summary: 'Start a new draft estimate for a project' })
  createDraft(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.estimatesService.createDraft(projectId, scope, currentUser?.id);
  }

  @RequireProjectPermission(PERMISSIONS.BOQ_VIEW)
  @Get()
  @ApiOperation({ summary: "List a project's estimates" })
  listForProject(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.estimatesService.listForProject(projectId, scope);
  }

  @RequireProjectPermission(PERMISSIONS.BOQ_VIEW)
  @Get(':estimateId')
  @ApiOperation({ summary: 'Get one estimate and its draft items' })
  findOne(
    @Param('projectId') projectId: string,
    @Param('estimateId') estimateId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.estimatesService.findOne(projectId, scope, estimateId);
  }

  @RequireProjectPermission(PERMISSIONS.BOQ_CREATE_ESTIMATE)
  @Post(':estimateId/items')
  @ApiOperation({
    summary:
      'Add a catalog material or a free-text custom item to a draft estimate',
  })
  addItem(
    @Param('projectId') projectId: string,
    @Param('estimateId') estimateId: string,
    @Body() dto: AddEstimateItemDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.estimatesService.addItem(
      projectId,
      scope,
      estimateId,
      dto,
      currentUser?.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.BOQ_CREATE_ESTIMATE)
  @Delete(':estimateId/items/:lineId')
  @ApiOperation({ summary: 'Remove an item from a draft estimate' })
  removeItem(
    @Param('projectId') projectId: string,
    @Param('estimateId') estimateId: string,
    @Param('lineId') lineId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.estimatesService.removeItem(
      projectId,
      scope,
      estimateId,
      lineId,
      currentUser?.id,
    );
  }
}
