import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
} from 'class-validator';

export class CreateProjectDto {
  @ApiPropertyOptional({ example: 'org_123' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  organizationId?: string;

  @ApiProperty({ example: 'Rohan Sharma' })
  @IsString()
  @MinLength(1)
  customerName: string;

  @ApiProperty({ example: 'Villa Construction - Phase 1' })
  @IsString()
  @MinLength(1)
  projectName: string;

  @ApiProperty({ example: 'Pune, Maharashtra' })
  @IsString()
  @MinLength(1)
  location: string;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  progressPercent?: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  daysOnSite?: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  daysRemaining?: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  amountPaidInr?: number;

  @ApiProperty({ example: 5000000 })
  @IsInt()
  @Min(0)
  totalBudgetInr: number;

  @ApiPropertyOptional({ example: '' })
  @IsOptional()
  @IsString()
  alertText?: string;
}
