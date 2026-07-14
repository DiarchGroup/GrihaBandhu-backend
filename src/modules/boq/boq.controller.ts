import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { BoqService } from './boq.service';
import { UpdateBoqLineDto } from './dto/update-boq-line.dto';

@ApiTags('boq')
@Controller('projects/:projectId/boq')
export class BoqController {
  constructor(private readonly boqService: BoqService) {}

  @RequireProjectPermission(PERMISSIONS.BOQ_VIEW)
  @Get()
  @ApiOperation({ summary: 'Get the BOQ estimate for a project' })
  getBoq(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.boqService.getBoqForProject(projectId, organizationId);
  }

  @RequireProjectPermission(PERMISSIONS.BOQ_CREATE_ESTIMATE)
  @Patch(':lineId')
  @ApiOperation({ summary: 'Update a BOQ line quantity' })
  updateLine(
    @Param('projectId') projectId: string,
    @Param('lineId') lineId: string,
    @Body() dto: UpdateBoqLineDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.boqService.updateLineQuantity(
      projectId,
      organizationId,
      lineId,
      dto.quantity,
      currentUser?.id,
    );
  }
}
