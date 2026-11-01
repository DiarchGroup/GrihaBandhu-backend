import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsString,
  Min,
  IsOptional,
  IsUUID,
  MinLength,
  MaxLength,
} from 'class-validator';

export class CreateMilestonesDto {
  @ApiPropertyOptional({
    description: 'Idempotency key for safe creation retries',
  })
  @IsOptional()
  @IsUUID('4')
  requestKey?: string;
  @ApiProperty({
    example: 'Foundation Work',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @ApiProperty({
    example: '01 Oct 2026',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  date_label!: string;

  @ApiProperty({
    example: 'Completed',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  status!: string;

  @ApiProperty({
    example: 1,
  })
  @IsInt()
  @Min(0)
  sort_order!: number;
}
