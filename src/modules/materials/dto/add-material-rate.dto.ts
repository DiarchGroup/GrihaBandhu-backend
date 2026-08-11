import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

export class AddMaterialRateDto {
  @ApiProperty({ example: 450 })
  @IsInt()
  @Min(0)
  rateInr: number;
}
