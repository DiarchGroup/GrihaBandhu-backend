import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsString, Min, MinLength } from 'class-validator';

export class CreateBoqLineDto {
  @ApiProperty({ example: 'material_abc123' })
  @IsString()
  @MinLength(1)
  materialId: string;

  @ApiProperty({ example: 12.5 })
  @IsNumber()
  @Min(0.01)
  quantity: number;
}
