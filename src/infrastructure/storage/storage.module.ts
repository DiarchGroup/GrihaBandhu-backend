import { Global, Module } from '@nestjs/common';
import { LocalDiskStorage } from './local-disk.storage';
import { OBJECT_STORAGE } from './object-storage.interface';

// Global like AiModule, so feature modules inject OBJECT_STORAGE without
// importing anything. Only one implementation exists; a driver switch is not
// warranted until a second one does.
@Global()
@Module({
  providers: [{ provide: OBJECT_STORAGE, useClass: LocalDiskStorage }],
  exports: [OBJECT_STORAGE],
})
export class StorageModule {}
