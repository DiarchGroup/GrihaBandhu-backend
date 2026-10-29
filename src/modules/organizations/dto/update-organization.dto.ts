import { Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateOrganizationDto {
  // Supplier's registered state for GST intra-/inter-state determination
  // (Phase 4) — see BoqTotalsService. The only settable field today; add
  // @IsOptional() here if this endpoint grows to cover more than state.
  @ApiProperty({ example: 'Maharashtra' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  state: string;
}
