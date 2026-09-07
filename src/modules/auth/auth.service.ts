import {
  BadRequestException,
  Injectable,
  NotImplementedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { WorkosService } from '../../infrastructure/workos/workos.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { ProjectsService } from '../projects/projects.service';
import { UsersService } from '../users/users.service';
import { RegisterDto } from './dto/register.dto';
import {
  encodeAuthModeState,
  normalizeAuthMode,
  resolveWorkosRedirectUri,
  type AuthMode,
} from './auth-mode';

interface WorkosRequestError {
  status: number;
}

function isWorkosRequestError(error: unknown): error is WorkosRequestError {
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as WorkosRequestError).status === 'number'
  );
}

// Owns the WorkOS AuthKit lifecycle end to end (login redirect, callback,
// logout) and keeps the local `users`/`organizations` shadow tables in sync
// with WorkOS, which stays the source of truth for identity.
@Injectable()
export class AuthService {
  constructor(
    private readonly workos: WorkosService,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly organizationsService: OrganizationsService,
    private readonly projectsService: ProjectsService,
  ) {}

  getAuthorizationUrl(mode?: AuthMode): string {
    const authMode = normalizeAuthMode(mode);
    const productionRedirectUri =
      this.configService.getOrThrow<string>('workos.redirectUri');
    const signingSecret = this.configService.getOrThrow<string>(
      'workos.cookiePassword',
    );

    return this.workos.userManagement.getAuthorizationUrl({
      provider: 'authkit',
      redirectUri: resolveWorkosRedirectUri(authMode, productionRedirectUri),
      state: encodeAuthModeState(authMode, signingSecret),
    });
  }

  async handleCallback(code: string) {
    const authResult = await this.workos.userManagement
      .authenticateWithCode({
        code,
        session: {
          sealSession: true,
          cookiePassword: this.configService.getOrThrow<string>(
            'workos.cookiePassword',
          ),
        },
      })
      .catch((error: unknown) => {
        if (isWorkosRequestError(error) && error.status < 500) {
          throw new BadRequestException('Invalid or expired login code');
        }
        throw error;
      });

    const resolvedName =
      authResult.user.name ??
      ([authResult.user.firstName, authResult.user.lastName]
        .filter(Boolean)
        .join(' ') ||
        null);

    // Lazy upsert fallback: keep the local shadow rows in sync even if the
    // WorkOS webhooks for this user/organization haven't been delivered yet.
    await this.usersService.upsertFromWorkos({
      id: authResult.user.id,
      email: authResult.user.email,
      name: resolvedName,
    });

    if (authResult.organizationId) {
      const organization = await this.workos.organizations.getOrganization(
        authResult.organizationId,
      );
      await this.organizationsService.upsertFromWorkos({
        id: organization.id,
        name: organization.name,
      });

      // Lazy-sync fallback: the invitation.accepted webhook is the primary
      // path for turning an accepted project invitation into a project role,
      // but webhook delivery isn't guaranteed (missed subscription, dropped
      // event, or a race with the DB transaction that creates the
      // project_invitations row). Re-running it here, on every login, is
      // safe and idempotent — see resolvePendingInvitationsForEmail's
      // claim-based race handling.
      await this.projectsService.resolvePendingInvitationsForEmail(
        authResult.user.email,
        authResult.organizationId,
        authResult.user.id,
        'login.lazy_sync',
      );
    }

    return {
      sealedSession: authResult.sealedSession,
      user: { ...authResult.user, name: resolvedName },
    };
  }

  register(_registerDto: RegisterDto) {
    throw new NotImplementedException('Register is not implemented yet');
  }

  async getCurrentUser(currentUser: AuthenticatedUser) {
    const user = await this.usersService.findOne(currentUser.id);
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      // Expose the user's landing-page preference to the frontend so it can
      // decide whether to show the welcome/landing page after login.
      skipLandingPage: Boolean(user.skip_landing_page),
      organizationId: currentUser.organizationId,
      orgRoles: currentUser.orgRoles,
      isPlatformAdmin: currentUser.isPlatformAdmin,
    };
  }

  async logout(sessionData: string, returnTo?: string): Promise<string | null> {
    const session = this.workos.userManagement.loadSealedSession({
      sessionData,
      cookiePassword: this.configService.getOrThrow<string>(
        'workos.cookiePassword',
      ),
    });

    try {
      return await session.getLogoutUrl({ returnTo });
    } catch {
      // getLogoutUrl() re-authenticates internally and throws if that fails
      // (e.g. an expired access token). A dead session has nothing left to
      // revoke at WorkOS, but the cookie gets cleared either way — so this
      // still counts as a successful logout, just with no redirect to offer.
      return null;
    }
  }
}
