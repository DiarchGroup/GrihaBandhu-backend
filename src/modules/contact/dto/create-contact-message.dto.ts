import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';

export class CreateContactMessageDto {
  @ApiProperty({ example: 'Jane Doe' })
  @IsString()
  @MinLength(1)
  name: string;

  @ApiProperty({ example: '+91 9876543210' })
  @IsString()
  @MinLength(1)
  phone: string;

  @ApiPropertyOptional({ example: 'jane@example.com' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: 'Mumbai' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({ example: '30 x 40 ft' })
  @IsOptional()
  @IsString()
  plotSize?: string;

  @ApiProperty({ example: 'general-inquiry' })
  @IsString()
  @MinLength(1)
  helpType: string;

  @ApiPropertyOptional({ example: 'I would like to know more about...' })
  @IsOptional()
  @IsString()
  message?: string;
}
