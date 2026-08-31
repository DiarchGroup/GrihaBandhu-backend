import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
} from 'class-validator';

export const MATERIAL_ITEM_TYPES = [
  'MATERIAL',
  'LABOR',
  'EQUIPMENT',
  'PACKAGE',
] as const;
export type MaterialItemType = (typeof MATERIAL_ITEM_TYPES)[number];

export class CreateMaterialDto {
  @ApiProperty({ example: 'Ultratech OPC 53 Grade Cement' })
  @IsString()
  @MinLength(1)
  name: string;

  @ApiProperty({ example: 'cement' })
  @IsString()
  @MinLength(1)
  category: string;

  @ApiProperty({ example: 'bag' })
  @IsString()
  @MinLength(1)
  unit: string;

  @ApiProperty({ example: 420 })
  @IsInt()
  @Min(0)
  rateInr: number;

  // 0/1 rather than a boolean because the column is an Int (see materials in
  // prisma/schema.prisma); it is a catalog default-selection flag.
  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1)
  selected?: number;

  @ApiPropertyOptional({ example: 'BIS certified structural cement' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: MATERIAL_ITEM_TYPES, example: 'MATERIAL' })
  @IsOptional()
  @IsIn(MATERIAL_ITEM_TYPES)
  itemType?: MaterialItemType;

  @ApiPropertyOptional({ example: '2523' })
  @IsOptional()
  @IsString()
  hsnSacCode?: string;

  @ApiPropertyOptional({ example: 'supplier_abc123' })
  @IsOptional()
  @IsString()
  supplierId?: string;
}
