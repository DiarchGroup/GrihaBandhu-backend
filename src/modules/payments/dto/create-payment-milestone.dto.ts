import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  Min,
} from 'class-validator';

// 'Paid' is deliberately not a legal value here or on the update DTO — it is
// only ever reached through PaymentsService.confirmIntent, which keeps the
// payment_intent, receipt, and projects.amount_paid_inr in sync with it.
export const PAYMENT_MILESTONE_STATUSES = ['Due', 'Locked'] as const;
export type PaymentMilestoneStatus =
  (typeof PAYMENT_MILESTONE_STATUSES)[number];

export class CreatePaymentMilestoneDto {
  @ApiProperty({ example: 'Foundation' })
  @IsString()
  label: string;

  @ApiProperty({ example: 'On foundation completion' })
  @IsString()
  dateLabel: string;

  @ApiProperty({ example: 200000 })
  @IsInt()
  @IsPositive()
  amountInr: number;

  @ApiPropertyOptional({
    enum: PAYMENT_MILESTONE_STATUSES,
    default: 'Locked',
    description:
      'Defaults to Locked — a milestone only becomes payable once explicitly set to Due',
  })
  @IsOptional()
  @IsIn(PAYMENT_MILESTONE_STATUSES)
  status?: PaymentMilestoneStatus;

  @ApiPropertyOptional({ example: '' })
  @IsOptional()
  @IsString()
  certificationNote?: string;

  @ApiPropertyOptional({
    example: 1,
    description: 'Defaults to the next available sort position',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}
