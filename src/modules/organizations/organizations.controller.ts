import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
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
