import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  PROJECT_ASSIGNABLE_ROLE_IDS,
  ROLE_CATALOG,
} from '../../common/constants/permissions';

@ApiTags('roles')
@Controller('roles')
export class RolesController {
  @Get()
  @ApiOperation({ summary: 'List roles assignable to a project member' })
  list() {
    return ROLE_CATALOG.filter((role) =>
      PROJECT_ASSIGNABLE_ROLE_IDS.includes(role.id),
    ).map(({ id, name, description }) => ({ id, name, description }));
  }
}
