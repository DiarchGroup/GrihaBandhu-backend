import { Module } from '@nestjs/common';
import {
  ContractorPlansController,
  ContractorRosterController,
} from './contractors.controller';
import { ContractorsService } from './contractors.service';
@Module({
  controllers: [ContractorPlansController, ContractorRosterController],
  providers: [ContractorsService],
})
export class ContractorsModule {}
