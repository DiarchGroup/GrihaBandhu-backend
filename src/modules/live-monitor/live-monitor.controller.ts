import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { LiveMonitorService } from './live-monitor.service';

@ApiTags('live-monitor')
@Controller('projects/:projectId/live-monitor')
export class LiveMonitorController {
  constructor(private readonly liveMonitorService: LiveMonitorService) {}

  @RequireProjectPermission(PERMISSIONS.CAMERA_VIEW)
  @Get()
  @ApiOperation({ summary: 'Get site cameras and activity log for a project' })
  getLiveMonitor(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.liveMonitorService.getLiveMonitorForProject(
      projectId,
      organizationId,
    );
  }
}
