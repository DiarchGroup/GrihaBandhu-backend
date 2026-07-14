import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireOrgPermission } from '../../common/decorators/org-permissions.decorator';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

const MANAGE_USERS_PERMISSION = 'users:manage';

function canManage(currentUser: AuthenticatedUser | undefined): boolean {
  return Boolean(
    currentUser &&
      (currentUser.orgPermissions.includes(MANAGE_USERS_PERMISSION) ||
        currentUser.orgRoles.includes(MANAGE_USERS_PERMISSION)),
  );
}

function assertSelfOrManage(
  targetId: string,
  currentUser: AuthenticatedUser | undefined,
): void {
  if (currentUser?.id === targetId || canManage(currentUser)) {
    return;
  }
  throw new ForbiddenException(
    `Requires acting on your own user record or the '${MANAGE_USERS_PERMISSION}' organization permission`,
  );
}

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  @ApiOperation({ summary: 'Create a user' })
  create(
    @Body() createUserDto: CreateUserDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    // Real user records are normally synced via the WorkOS webhook
    // (UsersService.upsertFromWorkos); this endpoint only allows a caller to
    // create their own record, preventing an attacker from pre-creating a
    // row under someone else's id.
    if (createUserDto.id !== currentUser?.id) {
      throw new ForbiddenException('Can only create your own user record');
    }
    return this.usersService.create(createUserDto, currentUser?.id);
  }

  @Get()
  @RequireOrgPermission(MANAGE_USERS_PERMISSION)
  @ApiOperation({ summary: 'List all users' })
  findAll() {
    // TODO: scope to the caller's organization once user_org_roles is
    // enforced at runtime — today usersService.findAll() returns every user
    // in the system regardless of organization.
    return this.usersService.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a user by id' })
  findOne(
    @Param('id') id: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    assertSelfOrManage(id, currentUser);
    return this.usersService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a user' })
  update(
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    assertSelfOrManage(id, currentUser);
    return this.usersService.update(id, updateUserDto, currentUser?.id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a user' })
  remove(
    @Param('id') id: string,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    assertSelfOrManage(id, currentUser);
    return this.usersService.remove(id, currentUser?.id);
  }
}
