import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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

export class EstimateRoomDto {
  @ApiProperty({ example: 'Bedroom 1' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @ApiProperty({ example: 12 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  @Max(1000)
  length: number;

  @ApiProperty({ example: 14 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  @Max(1000)
  width: number;
}

export class EstimateFloorDto {
  @ApiProperty({ example: 'Ground floor' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  label: string;

  @ApiPropertyOptional({
    description:
      'Confirmed built-up area in the square of dimensionUnit. May be omitted when room dimensions are complete.',
    example: 950,
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(1_000_000)
  builtUpArea?: number;

  @ApiPropertyOptional({ type: [EstimateRoomDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EstimateRoomDto)
  rooms?: EstimateRoomDto[];
}

export class EstimateMaterialSelectionDto {
  @ApiProperty({ example: 'MASONRY_CEMENT' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  assemblyCode: string;

  @ApiProperty({ example: 'material_abc123' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  materialId: string;
}

export class GenerateEstimateFromPlannerDto {
  @ApiProperty({ example: 'planner_abc123' })
  @IsString()
  @MinLength(1)
  plannerSessionId: string;

  @ApiProperty({ example: 'v3' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  designRevision: string;

  @ApiProperty({ example: 'Pune, Maharashtra' })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  projectLocation: string;

  @ApiProperty({ enum: ['ft', 'm'], example: 'ft' })
  @IsIn(['ft', 'm'])
  dimensionUnit: 'ft' | 'm';

  @ApiProperty({ example: 30 })
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(10_000)
  plotWidth: number;

  @ApiProperty({ example: 50 })
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(10_000)
  plotDepth: number;

  @ApiProperty({ example: 3, minimum: 2.4, maximum: 6 })
  @Type(() => Number)
  @IsNumber()
  @Min(2.4)
  @Max(6)
  floorHeightM: number;

  @ApiProperty({ enum: ['RCC_FRAME', 'LOAD_BEARING'] })
  @IsIn(['RCC_FRAME', 'LOAD_BEARING'])
  structuralSystem: 'RCC_FRAME' | 'LOAD_BEARING';

  @ApiProperty({ example: 'AAC block' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  externalWallMaterial: string;

  @ApiProperty({ example: 200 })
  @Type(() => Number)
  @IsNumber()
  @Min(75)
  @Max(500)
  externalWallThicknessMm: number;

  @ApiProperty({ example: 'AAC block' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  internalWallMaterial: string;

  @ApiProperty({ example: 100 })
  @Type(() => Number)
  @IsNumber()
  @Min(75)
  @Max(500)
  internalWallThicknessMm: number;

  @ApiProperty({ enum: ['ECONOMY', 'STANDARD', 'PREMIUM'] })
  @IsIn(['ECONOMY', 'STANDARD', 'PREMIUM'])
  finishTier: 'ECONOMY' | 'STANDARD' | 'PREMIUM';

  @ApiProperty({ type: [EstimateFloorDto], maxItems: 5 })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EstimateFloorDto)
  floors: EstimateFloorDto[];

  @ApiPropertyOptional({
    type: [EstimateMaterialSelectionDto],
    description:
      'One explicit catalogue material choice for each material requirement returned by the preview endpoint.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => EstimateMaterialSelectionDto)
  materialSelections?: EstimateMaterialSelectionDto[];
}
