import {
  BadRequestException,
  Injectable,
  NotImplementedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WorkosService } from '../../infrastructure/workos/workos.service';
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

    // Lazy upsert fallback: keep the local shadow row in sync even if the
    // WorkOS webhook for this user hasn't been delivered yet.
    await this.usersService.upsertFromWorkos({
      id: authResult.user.id,
      email: authResult.user.email,
      name: authResult.user.name,
    });

    return {
      sealedSession: authResult.sealedSession,
      user: authResult.user,
    };
  }

  register(registerDto: RegisterDto) {
    throw new NotImplementedException('Register is not implemented yet');
  }
}
