import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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
export class CreateErasureRequestDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID('4') requestKey: string;
  @ApiProperty({
    description: 'Reason for review; no erasure is executed by this request',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  reason: string;
}
export class ErasureRevisionDto {
  @ApiProperty() @IsInt() @Min(0) revision: number;
}
export class ReviewErasureRequestDto extends ErasureRevisionDto {
  @ApiProperty({ enum: ['REVIEWING', 'AWAITING_POLICY'] })
  @IsIn(['REVIEWING', 'AWAITING_POLICY'])
  status: 'REVIEWING' | 'AWAITING_POLICY';
  @ApiProperty()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  note: string;
}
export class ListErasureRequestsDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  before?: string;
}
export class ListPrivacyErasureRequestsDto extends ListErasureRequestsDto {
  @ApiPropertyOptional({
    enum: ['REQUESTED', 'REVIEWING', 'AWAITING_POLICY', 'WITHDRAWN'],
  })
  @IsOptional()
  @IsIn(['REQUESTED', 'REVIEWING', 'AWAITING_POLICY', 'WITHDRAWN'])
  status?: string;
}
