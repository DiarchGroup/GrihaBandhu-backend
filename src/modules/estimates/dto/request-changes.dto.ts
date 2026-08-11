import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class RequestChangesDto {
  @ApiProperty({
    example: 'Please swap the marble flooring for tiles in the budget.',
  })
  @IsString()
  @MinLength(1)
  reason: string;
}
