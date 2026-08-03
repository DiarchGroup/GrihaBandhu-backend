import { ApiProperty } from '@nestjs/swagger';
import { IsPhoneNumber, IsString, MinLength } from 'class-validator';

export class SendDemoOtpDto {
  @ApiProperty({ example: '+919876543210' })
  @IsPhoneNumber('IN')
  phone: string;

  @ApiProperty({ example: 'My Dream Home' })
  @IsString()
  @MinLength(1)
  projectName: string;

  @ApiProperty({ example: 'Pune, Maharashtra' })
  @IsString()
  @MinLength(1)
  location: string;
}
