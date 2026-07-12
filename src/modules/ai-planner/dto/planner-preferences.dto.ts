import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsOptional, IsString, MinLength } from 'class-validator';

export class PlannerPreferencesDto {
  @ApiProperty({ example: '3' })
  @IsString()
  @MinLength(1)
  bhk: string;

  @ApiProperty({ example: 'modular' })
  @IsString()
  @MinLength(1)
  kitchen: string;

  @ApiProperty({ example: ['pooja-room', 'home-office'], type: [String] })
  @IsArray()
  @IsString({ each: true })
  specials: string[];

  @ApiProperty({
    example: ['solar-panels', 'rainwater-harvesting'],
    type: [String],
  })
  @IsArray()
  @IsString({ each: true })
  features: string[];

  @ApiProperty({ example: 'north-facing' })
  @IsString()
  @MinLength(1)
  vastu: string;

  @ApiPropertyOptional({ example: '30x40' })
  @IsOptional()
  @IsString()
  plotSize?: string;

  @ApiPropertyOptional({ example: '50-70 lakhs' })
  @IsOptional()
  @IsString()
  budget?: string;
}
