import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ImportEstimateRateItemDto {
  @ApiProperty({ example: 'RCC_M25' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  assemblyCode: string;

  @ApiProperty({ example: 'M25 ready mix concrete' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  label: string;

  @ApiProperty({ example: 'cum' })
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  unit: string;

  @ApiProperty({ example: 'DSR-5.33' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  sourceItemCode: string;

  @ApiProperty({ example: 5800 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  baseRateInr: number;

  @ApiPropertyOptional({ example: 8.5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-100)
  @Max(1000)
  adjustmentPercent?: number;
}

export class ImportEstimateRateBookDto {
  @ApiProperty({ example: 'Maharashtra-PWD-2026-Q2' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  version: string;

  @ApiProperty({
    enum: ['SUPPLIER_QUOTE', 'STATE_PWD_SOR', 'CPWD_DSR_DAR', 'CPWD_PAR'],
  })
  @IsIn(['SUPPLIER_QUOTE', 'STATE_PWD_SOR', 'CPWD_DSR_DAR', 'CPWD_PAR'])
  sourceCategory:
    'SUPPLIER_QUOTE' | 'STATE_PWD_SOR' | 'CPWD_DSR_DAR' | 'CPWD_PAR';

  @ApiProperty({ example: 'Pune, Maharashtra' })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  location: string;

  @ApiProperty({ example: '2026-04-01' })
  @IsDateString()
  effectiveDate: string;

  @ApiPropertyOptional({ example: '2027-03-31' })
  @IsOptional()
  @IsDateString()
  effectiveTo?: string;

  @ApiProperty({ type: [ImportEstimateRateItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ImportEstimateRateItemDto)
  items: ImportEstimateRateItemDto[];
}
