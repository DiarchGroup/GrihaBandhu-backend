import {
  Controller,
  Headers,
  Post,
  Req,
  BadRequestException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/decorators/public.decorator';
import { WorkosWebhooksService } from './workos-webhooks.service';

@ApiTags('webhooks')
@Controller('webhooks/workos')
export class WorkosWebhooksController {
  constructor(private readonly workosWebhooksService: WorkosWebhooksService) {}

  @Public()
  @SkipThrottle()
  @Post()
  @ApiOperation({ summary: 'Receive WorkOS user sync webhooks' })
  async handle(
    @Req() request: RawBodyRequest<Request>,
    @Headers('workos-signature') signature: string,
  ) {
    if (!request.rawBody) {
      throw new BadRequestException('Missing raw request body');
    }
    await this.workosWebhooksService.handleEvent(request.rawBody, signature);
    return { received: true };
  }
}
