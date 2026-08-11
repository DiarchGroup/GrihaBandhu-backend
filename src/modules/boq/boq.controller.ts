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
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { BoqService } from './boq.service';
import { CreateBoqLineDto } from './dto/create-boq-line.dto';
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
    const scope = resolveProjectAccessScope(currentUser);
    return this.boqService.getBoqForProject(projectId, scope);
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
    const scope = resolveProjectAccessScope(currentUser);
    return this.boqService.updateLineQuantity(
      projectId,
      scope,
      lineId,
      dto.quantity,
      currentUser?.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.BOQ_CREATE_ESTIMATE)
  @Post()
  @ApiOperation({ summary: 'Add a material to the project BOQ' })
  addLine(
    @Param('projectId') projectId: string,
    @Body() dto: CreateBoqLineDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.boqService.addLine(projectId, scope, dto, currentUser?.id);
  }

  @RequireProjectPermission(PERMISSIONS.BOQ_CREATE_ESTIMATE)
  @Delete(':lineId')
  @ApiOperation({ summary: 'Remove a BOQ line' })
  removeLine(
    @Param('projectId') projectId: string,
    @Param('lineId') lineId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.boqService.removeLine(
      projectId,
      scope,
      lineId,
      currentUser?.id,
    );
  }
}
