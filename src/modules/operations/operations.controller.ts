import { Controller, Get, Header } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireOrgPermission } from '../../common/decorators/org-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { OperationsService } from './operations.service';
@ApiTags('operations')
@Controller('operations')
export class OperationsController {
  constructor(private readonly service: OperationsService) {}
  @Get('readiness')
  @Header('Cache-Control', 'private, no-store')
  @RequireOrgPermission(PERMISSIONS.PROJECT_CREATE)
  @ApiOperation({
    summary:
      'Read scoped queue health and explicit configuration states without invoking providers',
  })
  readiness(@CurrentUser() user: AuthenticatedUser) {
    return this.service.readiness(user);
  }
}
