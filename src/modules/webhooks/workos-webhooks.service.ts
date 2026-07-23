import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SignatureVerificationException } from '@workos-inc/node';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { WorkosService } from '../../infrastructure/workos/workos.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { ProjectsService } from '../projects/projects.service';
import { UsersService } from '../users/users.service';

@Injectable()
export class WorkosWebhooksService {
  constructor(
    private readonly workos: WorkosService,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly organizationsService: OrganizationsService,
    private readonly projectsService: ProjectsService,
    private readonly auditLogService: AuditLogService,
  ) {}

  async handleEvent(rawBody: Buffer, signature: string | undefined) {
    if (!signature) {
      throw new BadRequestException('Missing WorkOS-Signature header');
    }

    const secret = this.configService.getOrThrow<string>(
      'workos.webhookSecret',
    );
    const event = await this.workos.webhooks
      .constructEvent({
        payload: rawBody,
        sigHeader: signature,
        secret,
      })
      .catch((error: unknown) => {
        if (error instanceof SignatureVerificationException) {
          throw new BadRequestException('Invalid WorkOS webhook signature');
        }
        throw error;
      });

    switch (event.event) {
      case 'user.created':
      case 'user.updated':
        await this.usersService.upsertFromWorkos({
          id: event.data.id,
          email: event.data.email,
          name:
            event.data.name ??
            ([event.data.firstName, event.data.lastName]
              .filter(Boolean)
              .join(' ') ||
              null),
        });
        break;
      case 'user.deleted':
        await this.usersService.removeByIdIfExists(event.data.id);
        break;
      case 'organization.created':
      case 'organization.updated':
        await this.organizationsService.upsertFromWorkos({
          id: event.data.id,
          name: event.data.name,
        });
        break;
      case 'organization.deleted':
        await this.organizationsService.removeByIdIfExists(event.data.id);
        break;
      case 'invitation.accepted':
        await this.auditLogService.record({
          organizationId: event.data.organizationId ?? undefined,
          action: event.event,
          resourceType: 'invitation',
          resourceId: event.data.id,
          afterJson: event.data,
        });
        if (event.data.organizationId && event.data.acceptedUserId) {
          await this.projectsService.resolvePendingInvitationsForEmail(
            event.data.email,
            event.data.organizationId,
            event.data.acceptedUserId,
          );
        }
        break;
      case 'invitation.created':
      case 'invitation.revoked':
      case 'invitation.resent':
        await this.auditLogService.record({
          organizationId: event.data.organizationId ?? undefined,
          action: event.event,
          resourceType: 'invitation',
          resourceId: event.data.id,
          afterJson: event.data,
        });
        break;
      default:
        break;
    }
  }
}
