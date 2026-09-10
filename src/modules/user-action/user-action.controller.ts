import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import {
  EndSessionDto,
  SessionActivityDto,
  StartSessionDto,
} from './user-action.dto';
import { UserActionService } from './user-action.service';

@ApiTags('user-action')
@Controller('user-action')
export class UserActionController {
  constructor(private readonly userActionService: UserActionService) {}

  @Post('sessions/start')
  @ApiOperation({ summary: 'Create a user session and log the first event' })
  startSession(
    @CurrentUser() currentUser?: AuthenticatedUser,
    @Body() dto: StartSessionDto = {},
  ) {
    if (!currentUser) {
      throw new Error('Authenticated user required');
    }
    return this.userActionService.startSession(currentUser, dto);
  }

  @Post('sessions/activity')
  @ApiOperation({
    summary: 'Update the active session and record a user action event',
  })
  updateSessionActivity(
    @CurrentUser() currentUser?: AuthenticatedUser,
    @Body() dto: SessionActivityDto = {},
  ) {
    if (!currentUser) {
      throw new Error('Authenticated user required');
    }
    return this.userActionService.updateSessionActivity(currentUser, dto);
  }

  @Post('sessions/end')
  @ApiOperation({ summary: 'Close the active session' })
  endSession(
    @CurrentUser() currentUser?: AuthenticatedUser,
    @Body() dto: EndSessionDto = {},
  ) {
    if (!currentUser) {
      throw new Error('Authenticated user required');
    }
    return this.userActionService.endSession(currentUser, dto);
  }

  @Post('events')
  @ApiOperation({
    summary: 'Record a generic user event for the active session',
  })
  recordEvent(
    @CurrentUser() currentUser?: AuthenticatedUser,
    @Body() dto: SessionActivityDto = {},
  ) {
    if (!currentUser) {
      throw new Error('Authenticated user required');
    }
    return this.userActionService.updateSessionActivity(currentUser, dto);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Fetch the current user session summary' })
  getSummary(@CurrentUser() currentUser?: AuthenticatedUser) {
    if (!currentUser) {
      throw new Error('Authenticated user required');
    }
    return this.userActionService.getCurrentUserSummary(currentUser);
  }
}
