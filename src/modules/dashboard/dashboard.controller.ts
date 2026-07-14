import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { DashboardService } from './dashboard.service';

@ApiTags('dashboard')
@Controller('projects/:projectId/dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @RequireProjectPermission(PERMISSIONS.DASHBOARD_VIEW)
  @Get()
  @ApiOperation({ summary: 'Get the project dashboard summary' })
  getSummary(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.dashboardService.getSummaryForProject(
      projectId,
      organizationId,
    );
  }
}
