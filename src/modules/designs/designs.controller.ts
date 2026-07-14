import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { CreateDesignRevisionDto } from './dto/create-design-revision.dto';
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
    const organizationId = requireOrganizationId(currentUser);
    return this.designsService.getDesignsForProject(projectId, organizationId);
  }

  @RequireProjectPermission(PERMISSIONS.DRAWING_UPLOAD_REVISION)
  @Post('revisions')
  @ApiOperation({ summary: 'Request a design revision' })
  createRevision(
    @Param('projectId') projectId: string,
    @Body() dto: CreateDesignRevisionDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.designsService.createRevision(
      projectId,
      organizationId,
      dto,
      currentUser?.id,
    );
  }
}
