import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, Min } from 'class-validator';

export class UpdateBoqLineDto {
  @ApiProperty({ example: 12.5 })
  @IsNumber()
  @Min(0)
  quantity: number;
}
