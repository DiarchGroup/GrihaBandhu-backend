import { Body, Controller, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireOrgPermission } from '../../common/decorators/org-permissions.decorator';
import { PERMISSIONS } from '../../common/constants/permissions';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { SendInvitationDto } from './dto/send-invitation.dto';
import { OrganizationsService } from './organizations.service';

@ApiTags('organizations')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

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
