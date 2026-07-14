import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUrl } from 'class-validator';

export class LogoutDto {
  @ApiPropertyOptional({
    description: 'Where to send the browser after WorkOS revokes the session',
    example: 'http://localhost:3000/api/v1/health'
,
  })
  @IsOptional()
  @IsUrl({ require_tld: false })
  returnTo?: string;
}
