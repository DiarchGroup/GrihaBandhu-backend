import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
export class CreateFranchiseApplicationDto {
  @ApiProperty({ example: 'Jane Doe' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;
  @ApiProperty({ example: '+91 9876543210' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  phone: string;
  @ApiPropertyOptional({ example: 'Mumbai' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  city?: string;
  @ApiPropertyOptional({
    description: 'UUID v4 reused for an unchanged, unconfirmed submission',
  })
  @IsOptional()
  @IsUUID('4')
  idempotencyKey?: string;
}
