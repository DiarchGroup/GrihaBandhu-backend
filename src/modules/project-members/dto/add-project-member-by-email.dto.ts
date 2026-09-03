import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength } from 'class-validator';

export class AddProjectMemberByEmailDto {
  @ApiProperty({ example: 'member@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'role_site_supervisor' })
  @IsString()
  @MinLength(1)
  roleId: string;
}
