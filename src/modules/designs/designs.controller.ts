import { Body, Controller, Get, Param, Post, Patch } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { CreateDesignRevisionDto } from './dto/create-design-revision.dto';
import { ReviewDesignRevisionDto } from './dto/review-design-revision.dto';
import { DesignsService } from './designs.service';

@ApiTags('designs')
@Controller('projects/:projectId/designs')
export class DesignsController {
  constructor(private readonly designsService: DesignsService) {}

  @RequireProjectPermission(PERMISSIONS.DRAWING_VIEW)
  @Get()
  @ApiOperation({ summary: 'List design documents for a project' })
  getDesigns(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.designsService.getDesignsForProject(projectId, scope);
  }

  @RequireProjectPermission(PERMISSIONS.DRAWING_REQUEST_REVISION)
  @Post('revisions')
  @ApiOperation({ summary: 'Request a design revision' })
  createRevision(
    @Param('projectId') projectId: string,
    @Body() dto: CreateDesignRevisionDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.designsService.createRevision(
      projectId,
      scope,
      dto,
      currentUser?.id,
    );
  }
  @RequireProjectPermission(PERMISSIONS.DRAWING_VIEW)
  @Get('revisions')
  @ApiOperation({
    summary: 'List project revision requests and architect feedback',
  })
  listRevisions(
    @Param('projectId') projectId: string,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.designsService.listRevisions(
      projectId,
      resolveProjectAccessScope(user),
    );
  }

  @RequireProjectPermission(PERMISSIONS.DRAWING_REVIEW_REVISION)
  @Patch('revisions/:revisionId')
  @ApiOperation({
    summary: 'Review a revision request with homeowner-visible feedback',
  })
  reviewRevision(
    @Param('projectId') projectId: string,
    @Param('revisionId') revisionId: string,
    @Body() dto: ReviewDesignRevisionDto,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.designsService.reviewRevision(
      projectId,
      revisionId,
      resolveProjectAccessScope(user),
      dto,
      user?.id,
    );
  }
}
