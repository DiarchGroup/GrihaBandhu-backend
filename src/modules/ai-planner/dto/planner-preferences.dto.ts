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
  // Attaches the generated plan to an existing chat thread. Required as a real
  // field, not decoration: the global ValidationPipe runs with
  // forbidNonWhitelisted, so without it a client that sends sessionId gets a
  // 400 and chat/plan correlation is impossible.
  @ApiPropertyOptional({
    description:
      'Attach this plan to an existing chat session, replacing any plan already on it. Omit to start a new session.',
    example: 'planner_abc123',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  sessionId?: string;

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
    description:
      'Floor labels whose stored drawings survive this regenerate. Used by a floor-wise revision: only the revised floors lose their drawings and are redrawn. Ignored without sessionId. Not persisted with the preferences.',
    example: ['Ground floor'],
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  keepFloors?: string[];

  @ApiPropertyOptional({
    deprecated: true,
    description:
      'Ignored. Generate renders floor plans only; every other drawing type is requested one at a time via POST drawings. Still accepted so an older client does not trip forbidNonWhitelisted mid-deploy — delete once no client sends it.',
    example: ['floor-plan'],
    enum: DRAWING_TYPES,
    isArray: true,
  })
  @IsOptional()
  @IsArray()
  @IsIn(DRAWING_TYPES, { each: true })
  drawingTypes?: DrawingType[];
}
