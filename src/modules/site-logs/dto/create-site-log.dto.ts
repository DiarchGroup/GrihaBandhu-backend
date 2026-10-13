import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

// Multipart text fields arrive as strings, hence @Type on the number. The
// photos themselves are validated in the service (they are not DTO fields).
export class CreateSiteLogDto {
  @ApiProperty({ example: 'Ground floor slab shuttering completed.' })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  summary!: string;

  @ApiPropertyOptional({ example: 14, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000)
  labourCount?: number;

  @ApiPropertyOptional({ example: 'Sunny' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  weather?: string;

  @ApiPropertyOptional({
    example: '2026-10-13',
    description: 'Defaults to today (IST).',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  logDate?: string;
}
