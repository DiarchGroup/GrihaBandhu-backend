import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class AddProjectMemberDto {
  @ApiProperty({ example: 'user_01H8Z9M7XQKR3F4T2N5W6V7Y8X' })
  @IsString()
  @MinLength(1)
  userId: string;

  @ApiProperty({ example: 'role_site_supervisor' })
  @IsString()
  @MinLength(1)
  roleId: string;
}
