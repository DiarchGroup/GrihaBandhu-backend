import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

// Limit/offset rather than cursors: a project has tens of planner sessions,
// ordered by an ISO created_at string that sorts correctly, so a cursor scheme
// would buy nothing.
//
// Note the global ValidationPipe runs with forbidNonWhitelisted, which applies
// to query DTOs too — any extra query param (a cache-buster, ?page=) is a 400.
export class ListPlannerSessionsDto {
  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}
