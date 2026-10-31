import { Transform } from 'class-transformer';
import {
  ApiProperty,
  ApiPropertyOptional,
  PartialType,
  OmitType,
} from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
export class ContractorPageDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') cursor?: string;
}
export class CreateContractorDto {
  @ApiProperty() @IsUUID('4') requestKey: string;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name: string;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  trade: string;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  city: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  contactDetails?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  notes?: string;
  @ApiPropertyOptional({ enum: ['UNKNOWN', 'AVAILABLE', 'UNAVAILABLE'] })
  @IsOptional()
  @IsIn(['UNKNOWN', 'AVAILABLE', 'UNAVAILABLE'])
  availability?: 'UNKNOWN' | 'AVAILABLE' | 'UNAVAILABLE';
}
export class UpdateContractorDto extends PartialType(
  OmitType(CreateContractorDto, ['requestKey'] as const),
) {
  @ApiProperty() @IsInt() @Min(1) expectedRevision: number;
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: 'ACTIVE' | 'INACTIVE';
  @ApiPropertyOptional({ enum: ['NOT_REVIEWED', 'REVIEWED'] })
  @IsOptional()
  @IsIn(['NOT_REVIEWED', 'REVIEWED'])
  internalReview?: 'NOT_REVIEWED' | 'REVIEWED';
  @ApiPropertyOptional({
    description:
      'Operator note for an internal record review, not credential verification',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  reviewNote?: string;
}
export class CreateContractorPlanDto {
  @ApiProperty() @IsUUID('4') requestKey: string;
  @ApiProperty() @IsUUID('4') contractorId: string;
  @ApiPropertyOptional({ description: 'Private project-team planning notes' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  notes?: string;
}
export class CancelContractorPlanDto {
  @ApiProperty() @IsInt() @Min(1) expectedRevision: number;
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  note: string;
}
