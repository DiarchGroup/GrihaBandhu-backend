import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WorkOS } from '@workos-inc/node';

@Injectable()
export class WorkosService extends WorkOS {
  constructor(configService: ConfigService) {
    super(configService.getOrThrow<string>('workos.apiKey'), {
      clientId: configService.getOrThrow<string>('workos.clientId'),
    });
  }
}
