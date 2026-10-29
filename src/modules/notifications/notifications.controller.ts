import { Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsUUID, IsOptional } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { NotificationsService } from './notifications.service';
class InboxQuery {
  @IsOptional() @IsUUID('4') before?: string;
}
@ApiTags('notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}
  @Get()
  @ApiOperation({ summary: "List the caller's private in-app notifications" })
  list(@CurrentUser() user: AuthenticatedUser, @Query() query: InboxQuery) {
    return this.service.list(user.id, query.before);
  }
  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark an owned notification as read (idempotent)' })
  read(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.markRead(user.id, id);
  }
}
