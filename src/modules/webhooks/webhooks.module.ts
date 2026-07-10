import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { WorkosWebhooksController } from './workos-webhooks.controller';
import { WorkosWebhooksService } from './workos-webhooks.service';

@Module({
  imports: [UsersModule],
  controllers: [WorkosWebhooksController],
  providers: [WorkosWebhooksService],
})
export class WebhooksModule {}
