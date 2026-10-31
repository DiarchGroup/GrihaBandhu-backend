import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireOrgPermission } from '../../common/decorators/org-permissions.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { ContractorsService } from './contractors.service';
import {
  CancelContractorPlanDto,
  ContractorPageDto,
  CreateContractorDto,
  CreateContractorPlanDto,
  UpdateContractorDto,
} from './dto/contractors.dto';
@ApiTags('contractor-roster')
@RequireOrgPermission(PERMISSIONS.PROJECT_CREATE)
@Controller('contractors')
export class ContractorRosterController {
  constructor(private readonly service: ContractorsService) {}
  @Get()
  @ApiOperation({
    summary:
      'List the caller organization’s private internal contractor roster',
  })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() page: ContractorPageDto,
  ) {
    return this.service.roster(user, page.cursor);
  }
  @Post()
  @ApiOperation({
    summary:
      'Record an idempotent unreviewed contractor entry; sends no communication',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateContractorDto,
  ) {
    return this.service.create(user, dto);
  }
  @Patch(':id')
  @ApiOperation({
    summary:
      'Update internal metadata or operator review with optimistic revision checking; does not verify credentials',
  })
  update(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateContractorDto,
  ) {
    return this.service.update(id, user, dto);
  }
}
@ApiTags('contractor-plans')
@Controller('projects/:projectId')
export class ContractorPlansController {
  constructor(private readonly service: ContractorsService) {}
  @Get('contractor-options')
  @RequireProjectPermission(PERMISSIONS.PROJECT_EDIT)
  @ApiOperation({
    summary:
      'List non-contact details of active internally reviewed organization entries for project planning',
  })
  options(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() page: ContractorPageDto,
  ) {
    return this.service.options(projectId, user, page.cursor);
  }
  @Get('contractor-plans')
  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  @ApiOperation({
    summary:
      'List this project’s internal contractor plans; excludes roster contacts and private operator notes',
  })
  plans(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() page: ContractorPageDto,
  ) {
    return this.service.plans(projectId, user, page.cursor);
  }
  @Post('contractor-plans')
  @RequireProjectPermission(PERMISSIONS.PROJECT_EDIT)
  @ApiOperation({
    summary:
      'Record an idempotent project plan; does not dispatch, reserve or confirm a contractor',
  })
  create(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateContractorPlanDto,
  ) {
    return this.service.createPlan(projectId, user, dto);
  }
  @Patch('contractor-plans/:id/cancel')
  @RequireProjectPermission(PERMISSIONS.PROJECT_EDIT)
  @ApiOperation({
    summary:
      'Cancel a planning record with audit; sends no cancellation communication',
  })
  cancel(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CancelContractorPlanDto,
  ) {
    return this.service.cancelPlan(projectId, id, user, dto);
  }
}
