import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { GenerateJobDto, DrawingJobDto } from './dto/planner-job.dto';
import { PlannerJobsService } from './planner-jobs.service';
@ApiTags('ai-planner-jobs')
@RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
@Controller('projects/:projectId/ai-planner/jobs')
export class PlannerJobsController {
  constructor(private readonly jobs: PlannerJobsService) {}
  @Post('generate')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Persist a durable plan generation job and return immediately',
  })
  generate(
    @Param('projectId') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: GenerateJobDto,
  ) {
    return this.jobs.enqueue(
      id,
      resolveProjectAccessScope(user),
      dto,
      'GENERATE',
      user.id,
    );
  }
  @Post('drawings')
  @HttpCode(202)
  @ApiOperation({ summary: 'Persist a durable single-drawing job' })
  drawing(
    @Param('projectId') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DrawingJobDto,
  ) {
    return this.jobs.enqueue(
      id,
      resolveProjectAccessScope(user),
      dto,
      'DRAWING',
      user.id,
    );
  }
  @Get()
  @ApiOperation({
    summary: 'List the caller’s most recent project planner jobs',
  })
  list(@Param('projectId') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.jobs.list(id, resolveProjectAccessScope(user), user.id);
  }
  @Get(':jobId')
  @ApiOperation({
    summary:
      'Read or reconcile an owned planner job without repeating provider work',
  })
  get(
    @Param('projectId') id: string,
    @Param('jobId') jobId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.jobs.get(id, jobId, resolveProjectAccessScope(user), user.id);
  }
  @Post(':jobId/close')
  @ApiOperation({
    summary:
      'Close queued or uncertain owned work; fence late persistence and never replay provider calls',
  })
  close(
    @Param('projectId') id: string,
    @Param('jobId') jobId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.jobs.closeUncertain(
      id,
      jobId,
      resolveProjectAccessScope(user),
      user.id,
    );
  }
}
