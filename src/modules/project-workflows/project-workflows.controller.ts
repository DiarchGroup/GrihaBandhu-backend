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
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { RequirePlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { ProjectWorkflowsService } from './project-workflows.service';
import {
  CreateConsultationDto,
  UpdateConsultationDto,
  CreateProposalDto,
  ProposalRevisionDto,
  ProposalDecisionDto,
  WithdrawProposalDto,
  WorkflowPageDto,
  UpdateFranchiseReviewDto,
} from './dto/project-workflows.dto';
@ApiTags('project-workflows')
@Controller('projects/:projectId/workflows')
export class ProjectWorkflowsController {
  constructor(private readonly service: ProjectWorkflowsService) {}
  @Get('consultations')
  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  @ApiOperation({
    summary:
      'List recorded consultation requests and manually scheduled appointments',
  })
  consultations(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() page: WorkflowPageDto,
  ) {
    return this.service.consultations(projectId, user, page.cursor);
  }
  @Post('consultations')
  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  @ApiOperation({
    summary: 'Record an idempotent consultation request; sends no invitation',
  })
  request(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateConsultationDto,
  ) {
    return this.service.requestConsultation(projectId, user, dto);
  }
  @Patch('consultations/:id')
  @RequireProjectPermission(PERMISSIONS.PROJECT_EDIT)
  @ApiOperation({
    summary:
      'Manually schedule, complete or cancel a consultation with revision checking',
  })
  update(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateConsultationDto,
  ) {
    return this.service.updateConsultation(projectId, id, user, dto);
  }
  @Get('proposal-sources')
  @RequireProjectPermission(PERMISSIONS.PROJECT_EDIT)
  @ApiOperation({
    summary:
      'List latest immutable snapshots of published verified project estimates',
  })
  sources(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() page: WorkflowPageDto,
  ) {
    return this.service.proposalSources(projectId, user, page.cursor);
  }
  @Get('proposals')
  @RequireProjectPermission(PERMISSIONS.BOQ_VIEW)
  @ApiOperation({
    summary:
      'List immutable project proposal versions and authenticated scope decisions',
  })
  proposals(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() page: WorkflowPageDto,
  ) {
    return this.service.proposals(projectId, user, page.cursor);
  }
  @Post('proposals')
  @RequireProjectPermission(PERMISSIONS.PROJECT_EDIT)
  @ApiOperation({
    summary:
      'Create an idempotent immutable proposal version linked to a verified BOQ snapshot',
  })
  create(
    @Param('projectId') projectId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateProposalDto,
  ) {
    return this.service.createProposal(projectId, user, dto);
  }
  @Post('proposals/:id/publish')
  @RequireProjectPermission(PERMISSIONS.PROJECT_EDIT)
  @ApiOperation({
    summary:
      'Publish a proposal version internally; no external message or signature',
  })
  publish(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ProposalRevisionDto,
  ) {
    return this.service.publishProposal(
      projectId,
      id,
      user,
      dto.expectedRevision,
    );
  }
  @Patch('proposals/:id/decision')
  @RequireProjectPermission(PERMISSIONS.ESTIMATE_APPROVE)
  @ApiOperation({
    summary:
      'Record the assigned homeowner’s scope decision; never creates a contract or payment',
  })
  decide(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ProposalDecisionDto,
  ) {
    return this.service.decideProposal(projectId, id, user, dto);
  }
  @Post('proposals/:id/withdraw')
  @RequireProjectPermission(PERMISSIONS.PROJECT_EDIT)
  @ApiOperation({
    summary: 'Withdraw an unaccepted proposal version with an audit note',
  })
  withdraw(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: WithdrawProposalDto,
  ) {
    return this.service.withdrawProposal(projectId, id, user, dto);
  }
}
@ApiTags('franchise-review')
@RequirePlatformAdmin()
@Controller('franchise/reviews')
export class FranchiseReviewController {
  constructor(private readonly service: ProjectWorkflowsService) {}
  @Get('funnel')
  @ApiOperation({
    summary:
      'Count internal application review states; not CRM sales or franchise approval',
  })
  funnel(@CurrentUser() user: AuthenticatedUser) {
    return this.service.franchiseFunnel(user);
  }
  @Get()
  @ApiOperation({
    summary: 'List captured franchise applications and internal review records',
  })
  list(@CurrentUser() user: AuthenticatedUser, @Query() page: WorkflowPageDto) {
    return this.service.franchiseReviews(user, page.cursor);
  }
  @Get(':applicationId/history')
  @ApiOperation({
    summary:
      'List private internal franchise review history without request metadata',
  })
  history(
    @Param('applicationId') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() page: WorkflowPageDto,
  ) {
    return this.service.franchiseHistory(id, user, page.cursor);
  }
  @Patch(':applicationId')
  @ApiOperation({
    summary:
      'Record unverified franchise qualification and internal review with optimistic concurrency',
  })
  update(
    @Param('applicationId') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateFranchiseReviewDto,
  ) {
    return this.service.reviewFranchise(id, user, dto);
  }
}
