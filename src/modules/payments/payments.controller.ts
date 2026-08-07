import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { resolveProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { CreatePaymentIntentDto } from './dto/create-payment-intent.dto';
import { CreatePaymentMilestoneDto } from './dto/create-payment-milestone.dto';
import { UpdatePaymentMilestoneDto } from './dto/update-payment-milestone.dto';
import { PaymentsService } from './payments.service';

@ApiTags('payments')
@Controller('projects/:projectId/payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @RequireProjectPermission(PERMISSIONS.PAYMENT_VIEW)
  @Get()
  @ApiOperation({ summary: 'Get payment milestones for a project' })
  getPayments(
    @Param('projectId') projectId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.paymentsService.getPaymentsForProject(projectId, scope);
  }

  @RequireProjectPermission(PERMISSIONS.PAYMENT_MILESTONE_MANAGE)
  @Post('milestones')
  @ApiOperation({ summary: "Create a project's payment milestone" })
  createMilestone(
    @Param('projectId') projectId: string,
    @Body() dto: CreatePaymentMilestoneDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.paymentsService.createMilestone(
      projectId,
      scope,
      dto,
      currentUser?.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.PAYMENT_MILESTONE_MANAGE)
  @Patch('milestones/:milestoneId')
  @ApiOperation({ summary: 'Update a payment milestone' })
  updateMilestone(
    @Param('projectId') projectId: string,
    @Param('milestoneId') milestoneId: string,
    @Body() dto: UpdatePaymentMilestoneDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.paymentsService.updateMilestone(
      projectId,
      scope,
      milestoneId,
      dto,
      currentUser?.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.PAYMENT_TRIGGER_REQUEST)
  @Post('intents')
  @ApiOperation({ summary: 'Create a payment intent for a due milestone' })
  createIntent(
    @Param('projectId') projectId: string,
    @Body() dto: CreatePaymentIntentDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.paymentsService.createIntent(
      projectId,
      scope,
      dto,
      currentUser?.id,
    );
  }

  @RequireProjectPermission(PERMISSIONS.PAYMENT_MARK_PAID)
  @Post('intents/:intentId/confirm')
  @ApiOperation({
    summary: 'Manually confirm a pending payment intent (money received)',
  })
  confirmIntent(
    @Param('projectId') projectId: string,
    @Param('intentId') intentId: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const scope = resolveProjectAccessScope(currentUser);
    return this.paymentsService.confirmIntent(
      projectId,
      intentId,
      scope,
      currentUser?.id,
    );
  }
}
