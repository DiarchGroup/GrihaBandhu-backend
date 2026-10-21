import { Module } from '@nestjs/common';
import { Diarch360Adapter } from '../../infrastructure/diarch360/diarch360.adapter';
import { ContactCrmSyncService } from './contact-crm-sync.service';
import { ContactController } from './contact.controller';
import { ContactService } from './contact.service';

@Module({
  controllers: [ContactController],
  providers: [ContactService, ContactCrmSyncService, Diarch360Adapter],
})
export class ContactModule {}
