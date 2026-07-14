import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../common/decorators/project-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { CreatePaymentIntentDto } from './dto/create-payment-intent.dto';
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
    const organizationId = requireOrganizationId(currentUser);
    return this.paymentsService.getPaymentsForProject(
      projectId,
      organizationId,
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
    const organizationId = requireOrganizationId(currentUser);
    return this.paymentsService.createIntent(
      projectId,
      organizationId,
      dto,
      currentUser?.id,
    );
  }
}
