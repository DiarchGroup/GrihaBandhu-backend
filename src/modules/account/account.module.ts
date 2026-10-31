import {
  AccountErasureController,
  PrivacyErasureController,
} from './account-erasure.controller';
import { AccountErasureService } from './account-erasure.service';
import { Module } from '@nestjs/common';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';
@Module({
  controllers: [
    AccountController,
    AccountErasureController,
    PrivacyErasureController,
  ],
  providers: [AccountService, AccountErasureService],
})
export class AccountModule {}
