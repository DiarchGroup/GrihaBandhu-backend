import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { ListNotificationsQueryDto } from './dto/list-notifications.query.dto';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: "List the caller's own notifications" })
  list(
    @Query() query: ListNotificationsQueryDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.notificationsService.listForUser(
      organizationId,
      currentUser!.id,
      query,
    );
  }

  @Get('preferences')
  @ApiOperation({ summary: "Get the caller's notification preferences" })
  getPreferences(@CurrentUser() currentUser?: AuthenticatedUser) {
    const organizationId = requireOrganizationId(currentUser);
    return this.notificationsService.getPreferences(
      organizationId,
      currentUser!.id,
    );
  }

  @Put('preferences')
  @ApiOperation({ summary: "Upsert the caller's notification preferences" })
  setPreferences(
    @Body() dto: UpdatePreferencesDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.notificationsService.setPreferences(
      organizationId,
      currentUser!.id,
      dto,
    );
  }

  @Post('read-all')
  @ApiOperation({ summary: "Mark all of the caller's notifications read" })
  markAllRead(@CurrentUser() currentUser?: AuthenticatedUser) {
    const organizationId = requireOrganizationId(currentUser);
    return this.notificationsService.markAllRead(
      organizationId,
      currentUser!.id,
    );
  }

  @Post(':id/read')
  @ApiOperation({ summary: 'Mark one notification read' })
  markRead(
    @Param('id') id: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.notificationsService.markRead(
      organizationId,
      currentUser!.id,
      id,
    );
  }
}
