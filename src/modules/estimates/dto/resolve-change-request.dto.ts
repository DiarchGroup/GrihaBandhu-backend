import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class ResolveChangeRequestDto {
  @ApiPropertyOptional({
    example: 'Swapped to tiles as requested, updated pricing.',
  })
  @IsOptional()
  @IsString()
  resolutionNote?: string;
}
