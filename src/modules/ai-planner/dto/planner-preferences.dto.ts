import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import type { DrawingType } from '../../../infrastructure/ai/ai-provider.interface';

const DRAWING_TYPES: DrawingType[] = [
  'floor-plan',
  'electrical',
  'plumbing',
  'vastu',
  'elevation',
];

export class FloorSpecDto {
  @ApiProperty({ example: 'Second floor' })
  @IsString()
  @MinLength(1)
  floor: string;

  @ApiProperty({ example: ['gym', 'guest bedroom'], type: [String] })
  @IsArray()
  @IsString({ each: true })
  rooms: string[];

  @ApiPropertyOptional({ example: 'north-east corner reserved for pooja' })
  @IsOptional()
  @IsString()
  notes?: string;
}

export class PlannerPreferencesDto {
  @ApiProperty({ example: '3' })
  @IsString()
  @MinLength(1)
  bhk: string;

  @ApiProperty({ example: 'modular' })
  @IsString()
  @MinLength(1)
  kitchen: string;

  @ApiProperty({ example: ['pooja-room', 'home-office'], type: [String] })
  @IsArray()
  @IsString({ each: true })
  specials: string[];

  @ApiProperty({
    example: ['solar-panels', 'rainwater-harvesting'],
    type: [String],
  })
  @IsArray()
  @IsString({ each: true })
  features: string[];

  @ApiProperty({ example: 'north-facing' })
  @IsString()
  @MinLength(1)
  vastu: string;

  @ApiPropertyOptional({ example: '30x40' })
  @IsOptional()
  @IsString()
  plotSize?: string;

  @ApiPropertyOptional({ example: '50-70 lakhs' })
  @IsOptional()
  @IsString()
  budget?: string;

  @ApiPropertyOptional({
    description:
      'Auto-allocate this many floors. Ignored when floorSpecs is set.',
    example: 2,
    minimum: 1,
    maximum: 5,
    default: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  floors?: number;

  @ApiPropertyOptional({
    description:
      'Explicit per-floor room assignment. Overrides floors. Each floor gets exactly its listed rooms (e.g. swimming pool on the roof, gym on the second floor).',
    type: [FloorSpecDto],
    example: [
      { floor: 'Ground floor', rooms: ['living', 'kitchen', 'pooja room'] },
      { floor: 'Second floor', rooms: ['gym', 'guest bedroom'] },
      { floor: 'Roof / terrace', rooms: ['swimming pool', 'terrace garden'] },
    ],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FloorSpecDto)
  floorSpecs?: FloorSpecDto[];

  @ApiPropertyOptional({
    example: ['floor-plan', 'electrical'],
    enum: DRAWING_TYPES,
    isArray: true,
    default: ['floor-plan'],
  })
  @IsOptional()
  @IsArray()
  @IsIn(DRAWING_TYPES, { each: true })
  drawingTypes?: DrawingType[];
}
