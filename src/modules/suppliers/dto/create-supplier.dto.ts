import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MinLength } from 'class-validator';

export class CreateSupplierDto {
  @ApiProperty({ example: 'Sri Lakshmi Building Materials' })
  @IsString()
  @MinLength(1)
  name: string;

  @ApiPropertyOptional({ example: 'Phone: 98765xxxxx, GSTIN: 29ABCDE1234F1Z5' })
  @IsOptional()
  @IsString()
  contactInfo?: string;
}
