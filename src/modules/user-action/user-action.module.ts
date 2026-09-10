import { Module } from '@nestjs/common';
import { UserActionController } from './user-action.controller';
import { UserActionService } from './user-action.service';

@Module({
  controllers: [UserActionController],
  providers: [UserActionService],
  exports: [UserActionService],
})
export class UserActionModule {}
