import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
} from 'class-validator';
import { PROJECT_STATUSES } from '../project-status';
import type { ProjectStatus } from '../project-status';

export class CreateProjectDto {
  @ApiProperty({ example: 'Rohan Sharma' })
  @IsString()
  @MinLength(1)
  customerName: string;

  @ApiProperty({ example: 'rahul@example.com' })
  @IsEmail()
  clientEmail: string;

  @ApiProperty({ example: 'user_01H8Z9M7XQKR3F4T2N5W6V7Y8X' })
  @IsString()
  @MinLength(1)
  projectManagerUserId: string;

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

  // Optional project schedule. Must be provided together (both or neither) —
  // enforced in ProjectsService, not here, since it's a cross-field rule.
  // When both are set, daysOnSite/daysRemaining above are derived from them
  // instead of taken from manual input.
  @ApiPropertyOptional({ example: '2026-01-15' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-06-30' })
  @IsOptional()
  @IsDateString()
  endDate?: string;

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

  @ApiPropertyOptional({
    enum: PROJECT_STATUSES,
    default: 'In Progress',
    description: 'Manually set by an org admin; not derived automatically',
  })
  @IsOptional()
  @IsIn(PROJECT_STATUSES)
  status?: ProjectStatus;

  // Place of supply for GST intra-/inter-state determination (Phase 4) —
  // the project's physical site location, not the organization's
  // registered address (see BoqTotalsService).
  @ApiPropertyOptional({ example: 'Maharashtra' })
  @IsOptional()
  @IsString()
  siteState?: string;
}
