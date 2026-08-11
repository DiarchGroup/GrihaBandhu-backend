import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { AddEstimateItemDto } from './dto/add-estimate-item.dto';
import { ApproveEstimateDto } from './dto/approve-estimate.dto';
import { RequestChangesDto } from './dto/request-changes.dto';
import { ResolveChangeRequestDto } from './dto/resolve-change-request.dto';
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

  @RequireProjectPermission(PERMISSIONS.BOQ_CREATE_ESTIMATE)
  @Post(':estimateId/versions')
  @ApiOperation({
    summary:
      "Snapshot the estimate's current items and totals as a new immutable version",
  })
  createVersion(
    @Param('projectId') projectId: string,
    @Param('estimateId') estimateId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.estimatesService.createVersion(
      projectId,
      scope,
      estimateId,
      currentUser?.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.BOQ_VIEW)
  @Get(':estimateId/versions')
  @ApiOperation({ summary: "List an estimate's saved versions" })
  listVersions(
    @Param('projectId') projectId: string,
    @Param('estimateId') estimateId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.estimatesService.listVersions(projectId, scope, estimateId);
  }

  @RequireProjectPermission(PERMISSIONS.BOQ_VIEW)
  @Get(':estimateId/versions/:versionA/compare/:versionB')
  @ApiOperation({
    summary:
      'Compare two saved versions of an estimate — totals and item differences',
  })
  compareVersions(
    @Param('projectId') projectId: string,
    @Param('estimateId') estimateId: string,
    @Param('versionA') versionA: string,
    @Param('versionB') versionB: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.estimatesService.compareVersions(
      projectId,
      scope,
      estimateId,
      Number(versionA),
      Number(versionB),
    );
  }

  // Client or Project Manager per spec 4.3 row 6 — ESTIMATE_APPROVE is held
  // by both (see permissions.ts ROLE_CATALOG).
  @RequireProjectPermission(PERMISSIONS.ESTIMATE_APPROVE)
  @Post(':estimateId/approve')
  @ApiOperation({
    summary:
      'Approve an estimate — freezes its items and optionally creates a payment milestone',
  })
  approve(
    @Param('projectId') projectId: string,
    @Param('estimateId') estimateId: string,
    @Body() dto: ApproveEstimateDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.estimatesService.approve(
      projectId,
      scope,
      estimateId,
      dto,
      currentUser?.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.ESTIMATE_APPROVE)
  @Post(':estimateId/request-changes')
  @ApiOperation({
    summary:
      'Raise a change request instead of approving — the estimate stays a draft',
  })
  requestChanges(
    @Param('projectId') projectId: string,
    @Param('estimateId') estimateId: string,
    @Body() dto: RequestChangesDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.estimatesService.requestChanges(
      projectId,
      scope,
      estimateId,
      dto,
      currentUser?.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.BOQ_VIEW)
  @Get(':estimateId/change-requests')
  @ApiOperation({ summary: "List an estimate's change requests" })
  listChangeRequests(
    @Param('projectId') projectId: string,
    @Param('estimateId') estimateId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.estimatesService.listChangeRequests(
      projectId,
      scope,
      estimateId,
    );
  }

  @RequireProjectPermission(PERMISSIONS.BOQ_CREATE_ESTIMATE)
  @Post(':estimateId/change-requests/:changeRequestId/resolve')
  @ApiOperation({
    summary: "Resolve a change request after addressing the client's feedback",
  })
  resolveChangeRequest(
    @Param('projectId') projectId: string,
    @Param('estimateId') estimateId: string,
    @Param('changeRequestId') changeRequestId: string,
    @Body() dto: ResolveChangeRequestDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.estimatesService.resolveChangeRequest(
      projectId,
      scope,
      estimateId,
      changeRequestId,
      dto,
      currentUser?.id,
    );
  }
}
