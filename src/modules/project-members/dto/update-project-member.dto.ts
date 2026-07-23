import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class UpdateProjectMemberDto {
  @ApiProperty({ example: 'role_engineer_consultant' })
  @IsString()
  @MinLength(1)
  roleId: string;
}
