import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SignatureVerificationException } from '@workos-inc/node';
import { WorkosService } from '../../infrastructure/workos/workos.service';
import { UsersService } from '../users/users.service';

@Injectable()
export class WorkosWebhooksService {
  constructor(
    private readonly workos: WorkosService,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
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
          name: event.data.name,
        });
        break;
      case 'user.deleted':
        await this.usersService.removeByIdIfExists(event.data.id);
        break;
      default:
        break;
    }
  }
}
