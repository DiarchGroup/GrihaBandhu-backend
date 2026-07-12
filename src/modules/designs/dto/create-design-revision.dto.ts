import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class CreateDesignRevisionDto {
  @ApiProperty({ example: 'floor-plan' })
  @IsString()
  @MinLength(1)
  drawingType: string;

  @ApiProperty({ example: 'Please move the kitchen wall 2 feet to the left' })
  @IsString()
  @MinLength(1)
  details: string;
}
