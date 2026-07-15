import { Global, Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

// Global: NotificationsService.emit() is cross-cutting (payments, projects,
// documents, … all emit), so consumers inject it without importing this module —
// same pattern as AuditLogModule.
@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
