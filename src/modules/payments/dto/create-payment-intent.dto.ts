import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';

export enum PaymentMethod {
  UPI = 'upi',
  NEFT = 'neft',
  EMI = 'emi',
  CASH = 'cash',
}

export class CreatePaymentIntentDto {
  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.UPI })
  @IsEnum(PaymentMethod)
  method: PaymentMethod;

  @ApiPropertyOptional({
    description: 'Specific milestone to pay; defaults to the current due one',
    example: 'milestone_123',
  })
  @IsOptional()
  @IsString()
  milestoneId?: string;
}
