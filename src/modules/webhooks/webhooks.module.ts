import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module';
import { UsersModule } from '../users/users.module';
import { WorkosWebhooksController } from './workos-webhooks.controller';
import { WorkosWebhooksService } from './workos-webhooks.service';

@Module({
  imports: [UsersModule, OrganizationsModule],
  controllers: [WorkosWebhooksController],
  providers: [WorkosWebhooksService],
})
export class WebhooksModule {}
