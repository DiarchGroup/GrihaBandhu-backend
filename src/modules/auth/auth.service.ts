import {
  BadRequestException,
  Injectable,
  NotImplementedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WorkosService } from '../../infrastructure/workos/workos.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { UsersService } from '../users/users.service';
import { RegisterDto } from './dto/register.dto';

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

@Injectable()
export class AuthService {
  constructor(
    private readonly workos: WorkosService,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly organizationsService: OrganizationsService,
  ) {}

  getAuthorizationUrl(): string {
    return this.workos.userManagement.getAuthorizationUrl({
      provider: 'authkit',
      redirectUri: this.configService.getOrThrow<string>('workos.redirectUri'),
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
      ([authResult.user.firstName, authResult.user.lastName].filter(Boolean).join(' ') || null);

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
    }

    return {
      sealedSession: authResult.sealedSession,
      user: { ...authResult.user, name: resolvedName },
    };
  }

  register(registerDto: RegisterDto) {
    throw new NotImplementedException('Register is not implemented yet');
  }
}
