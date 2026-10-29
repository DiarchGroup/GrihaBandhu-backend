import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { DocumentsService } from './documents.service';
import {
  DocumentsController,
  DocumentOverviewController,
} from './documents.controller';
@Module({
  imports: [NotificationsModule],
  controllers: [DocumentsController, DocumentOverviewController],
  providers: [DocumentsService],
})
export class DocumentsModule {}
