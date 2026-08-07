import { PartialType } from '@nestjs/swagger';
import { CreatePaymentMilestoneDto } from './create-payment-milestone.dto';

export class UpdatePaymentMilestoneDto extends PartialType(
  CreatePaymentMilestoneDto,
) {}
