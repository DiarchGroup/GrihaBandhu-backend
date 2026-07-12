import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MinLength } from 'class-validator';

export class PlannerChatDto {
  @ApiPropertyOptional({ example: 'planner_abc123' })
  @IsOptional()
  @IsString()
  sessionId?: string;

  @ApiProperty({ example: 'What flooring works best for a rainy climate?' })
  @IsString()
  @MinLength(1)
  message: string;
}
