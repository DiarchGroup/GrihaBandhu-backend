import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Max, Min, MinLength } from 'class-validator';

export class CreateGstRateDto {
  @ApiProperty({ example: '2523' })
  @IsString()
  @MinLength(1)
  hsnSacCode: string;

  @ApiProperty({ example: 28 })
  @IsInt()
  @Min(0)
  @Max(100)
  ratePercent: number;
}
