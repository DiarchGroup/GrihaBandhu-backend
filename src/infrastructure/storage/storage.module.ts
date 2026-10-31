import { ObservedStorage } from './observed-storage';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LocalDiskStorage } from './local-disk.storage';
import { S3Storage } from './s3.storage';
import { OBJECT_STORAGE } from './object-storage.interface';

// Global like AiModule, so feature modules inject OBJECT_STORAGE without
// importing anything. Which implementation gets built is decided once here,
// from storage.driver — everything else in the app depends only on the
// OBJECT_STORAGE token, never on the concrete class.
@Global()
@Module({
  providers: [
    {
      provide: OBJECT_STORAGE,
      useFactory: (config: ConfigService) =>
        config.get<string>('storage.driver') === 's3'
          ? new ObservedStorage(new S3Storage(config), 's3')
          : new ObservedStorage(new LocalDiskStorage(config), 'local'),
      inject: [ConfigService],
    },
  ],
  exports: [OBJECT_STORAGE],
})
export class StorageModule {}
