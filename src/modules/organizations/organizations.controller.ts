import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireOrgPermission } from '../../common/decorators/org-permissions.decorator';
import { RequirePlatformAdmin } from '../../common/decorators/platform-admin.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';
import { SendInvitationDto } from './dto/send-invitation.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';
import { OrganizationsService } from './organizations.service';

@ApiTags('organizations')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Get('me')
  @ApiOperation({ summary: "Get the caller's own organization" })
  async getMyOrganization(@CurrentUser() currentUser?: AuthenticatedUser) {
    const organizationId = requireOrganizationId(currentUser);
    const organization =
      await this.organizationsService.findById(organizationId);
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }
    return organization;
  }

  // PROJECT_CREATE is org-scoped and ORG_ADMIN-only in ROLE_CATALOG — the
  // same permission access-tier.util.ts already uses as its "is this caller
  // an org admin" proxy, so reusing it here for org settings needs no new
  // permission.
  @RequireOrgPermission(PERMISSIONS.PROJECT_CREATE)
  @Patch('me')
  @ApiOperation({ summary: "Update the caller's own organization settings" })
  async updateMyOrganization(
    @Body() dto: UpdateOrganizationDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    const organizationId = requireOrganizationId(currentUser);
    return this.organizationsService.updateState(
      organizationId,
      dto.state,
      currentUser?.id,
    );
  }

  // WorkOS's own "users:manage" (plural) permission slug — distinct from
  // PERMISSIONS.USER_MANAGE ('user:manage', singular), which only seeds the
  // local project-scoped role_permissions table and is never provisioned in
  // WorkOS. Org-level RequireOrgPermission checks read straight off the
  // WorkOS session, so this must match WorkOS's slug exactly (see
  // users.controller.ts's MANAGE_USERS_PERMISSION for the same constant).
  @RequireOrgPermission('users:manage')
  @Get('me/members')
  @ApiOperation({ summary: "List the caller's organization's active members" })
  listMyMembers(@CurrentUser() currentUser?: AuthenticatedUser) {
    const organizationId = requireOrganizationId(currentUser);
    return this.organizationsService.listActiveMembers(organizationId);
  }

  @RequirePlatformAdmin()
  @Get()
  @ApiOperation({ summary: 'List all organizations (platform admin only)' })
  findAll() {
    return this.organizationsService.findAll();
  }

  @RequirePlatformAdmin()
  @Get(':organizationId/projects')
  @ApiOperation({
    summary: 'List projects for any organization (platform admin only)',
  })
  findProjectsForOrganization(@Param('organizationId') organizationId: string) {
    return this.organizationsService.findProjectsForOrganization(
      organizationId,
    );
  }

  @RequireOrgPermission(PERMISSIONS.INVITATIONS_SEND)
  @Post(':organizationId/invitations')
  @ApiOperation({ summary: 'Invite a user to an organization' })
  sendInvitation(
    @Param('organizationId') organizationId: string,
    @Body() dto: SendInvitationDto,
    @CurrentUser() currentUser?: AuthenticatedUser,
  ) {
    return this.organizationsService.sendInvitation(
      organizationId,
      dto,
      currentUser?.id,
    );
  }
}
