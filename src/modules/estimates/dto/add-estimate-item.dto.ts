import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
} from 'class-validator';

// Either materialId (catalog pick — label/category/unit/rate are always
// server-derived, never accepted here) or the four custom* fields (a
// free-text item with no catalog backing) must be supplied. That XOR isn't
// expressible cleanly with class-validator decorators, so EstimatesService
// enforces it explicitly and rejects anything else with a 400.
export class AddEstimateItemDto {
  @ApiPropertyOptional({ example: 'material_abc123' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  materialId?: string;

  @ApiPropertyOptional({ example: 'Site fencing (custom)' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  customLabel?: string;

  @ApiPropertyOptional({ example: 'sitework' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  customCategory?: string;

  @ApiPropertyOptional({ example: 'lot' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  customUnit?: string;

  // Only reachable by staff roles that already hold BOQ_CREATE_ESTIMATE
  // (Org Admin/PM/Site Supervisor) — never exposed to the client. A custom
  // item has no catalog row to derive a rate from, so this is the one
  // deliberate exception to "never accept a client-supplied rate": there is
  // no other source of truth for it, and the actor is trusted staff, not
  // the client selecting materials.
  @ApiPropertyOptional({ example: 15000 })
  @IsOptional()
  @IsInt()
  @Min(0)
  customRateInr?: number;

  @ApiPropertyOptional({ example: '9954' })
  @IsOptional()
  @IsString()
  customHsnSacCode?: string;

  @ApiPropertyOptional({ example: 12.5 })
  @IsNumber()
  @Min(0.01)
  quantity: number;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  wastagePercent?: number;

  @ApiPropertyOptional({ example: 10 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  marginPercent?: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  discountPercent?: number;
}
