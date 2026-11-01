import type { Response } from 'express';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Patch,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { AccountService } from './account.service';
export class AccountPreferencesDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  inAppNotifications?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() analyticsEnabled?: boolean;
}
@ApiTags('account')
@Controller('account')
export class AccountController {
  constructor(private readonly service: AccountService) {}
  @Get('preferences')
  @ApiOperation({
    summary: 'Read the caller’s notification and optional activity preferences',
  })
  preferences(@CurrentUser() user: AuthenticatedUser) {
    return this.service.preferences(user.id);
  }
  @Patch('preferences')
  @ApiOperation({ summary: 'Persist the caller’s account preferences' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AccountPreferencesDto,
  ) {
    return this.service.update(user.id, dto);
  }
  @Get('export')
  @Header('Cache-Control', 'private, no-store')
  @Header(
    'Content-Disposition',
    'attachment; filename="grihabandhu-account.json"',
  )
  @ApiOperation({
    summary:
      'Stream all of the caller’s account data in bounded JSON pages; interrupted exports are incomplete',
  })
  async export(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    const file = await this.service.exportData(user.id);
    if (response.destroyed) file.getStream().destroy();
    else response.once('close', () => file.getStream().destroy());
    return file;
  }
  @Delete('activity')
  @ApiOperation({
    summary:
      'Clear the caller’s optional activity history; preserve project, financial and audit records',
  })
  clear(@CurrentUser() user: AuthenticatedUser) {
    return this.service.clearActivity(user.id);
  }
}
