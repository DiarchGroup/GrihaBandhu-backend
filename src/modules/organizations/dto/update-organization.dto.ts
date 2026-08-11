import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class UpdateOrganizationDto {
  // Supplier's registered state for GST intra-/inter-state determination
  // (Phase 4) — see BoqTotalsService. The only settable field today; add
  // @IsOptional() here if this endpoint grows to cover more than state.
  @ApiProperty({ example: 'Maharashtra' })
  @IsString()
  @MinLength(1)
  state: string;
}
