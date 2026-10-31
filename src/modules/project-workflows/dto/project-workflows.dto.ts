import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
export const CONSULTATION_STATUSES = [
  'REQUESTED',
  'SCHEDULED',
  'COMPLETED',
  'CANCELLED',
] as const;
export const CONSULTATION_MODES = ['PHONE', 'VIDEO', 'SITE'] as const;
export const ATTENDANCE = ['PRESENT', 'ABSENT', 'NOT_RECORDED'] as const;
export const PROPOSAL_DECISIONS = [
  'ACCEPTED',
  'CHANGES_REQUESTED',
  'DEFERRED',
] as const;
export const FRANCHISE_REVIEW_STATUSES = [
  'NEW',
  'REVIEWING',
  'INFORMATION_REQUIRED',
  'NOT_PROCEEDING',
] as const;
export class WorkflowPageDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  cursor?: string;
}
export class CreateConsultationDto {
  @ApiProperty() @IsUUID('4') requestKey: string;
  @ApiPropertyOptional({
    description:
      'Preferred time, not a confirmed appointment; ISO timestamp with explicit timezone',
  })
  @IsOptional()
  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/)
  requestedAt?: string;
  @ApiProperty({ enum: CONSULTATION_MODES })
  @IsIn(CONSULTATION_MODES)
  mode: (typeof CONSULTATION_MODES)[number];
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  location?: string;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(4000)
  note: string;
}
export class SiteAssessmentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  siteAccess?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  measurements?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(4000)
  observations?: string;
}
export class UpdateConsultationDto {
  @ApiProperty() @IsInt() @Min(0) expectedRevision: number;
  @ApiProperty({ enum: CONSULTATION_STATUSES })
  @IsIn(CONSULTATION_STATUSES)
  status: (typeof CONSULTATION_STATUSES)[number];
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/)
  scheduledAt?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  timezone?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(240)
  durationMinutes?: number;
  @ApiPropertyOptional({ enum: CONSULTATION_MODES })
  @IsOptional()
  @IsIn(CONSULTATION_MODES)
  mode?: (typeof CONSULTATION_MODES)[number];
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  location?: string;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(4000)
  note: string;
  @ApiPropertyOptional({ enum: ATTENDANCE })
  @IsOptional()
  @IsIn(ATTENDANCE)
  attendance?: (typeof ATTENDANCE)[number];
  @ApiPropertyOptional({ type: SiteAssessmentDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SiteAssessmentDto)
  assessment?: SiteAssessmentDto;
}
export class CreateProposalDto {
  @ApiProperty() @IsUUID('4') requestKey: string;
  @ApiProperty()
  @IsString()
  @MaxLength(100)
  @MinLength(1)
  estimateVersionId: string;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title: string;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(10000)
  scopeText: string;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MaxLength(5000)
  exclusionsText: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') supersedesId?: string;
}
export class ProposalRevisionDto {
  @ApiProperty() @IsInt() @Min(0) expectedRevision: number;
}
export class ProposalDecisionDto extends ProposalRevisionDto {
  @ApiProperty({ enum: PROPOSAL_DECISIONS })
  @IsIn(PROPOSAL_DECISIONS)
  status: (typeof PROPOSAL_DECISIONS)[number];
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(4000)
  note: string;
}
export class WithdrawProposalDto extends ProposalRevisionDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(4000)
  note: string;
}
export class FranchiseQualificationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  budgetRange?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  experience?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  territory?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  operatorNotes?: string;
}
export class UpdateFranchiseReviewDto {
  @ApiProperty() @IsInt() @Min(0) expectedRevision: number;
  @ApiProperty({ enum: FRANCHISE_REVIEW_STATUSES })
  @IsIn(FRANCHISE_REVIEW_STATUSES)
  status: (typeof FRANCHISE_REVIEW_STATUSES)[number];
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(4000)
  note: string;
  @ApiPropertyOptional({ type: FranchiseQualificationDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => FranchiseQualificationDto)
  qualification?: FranchiseQualificationDto;
}
