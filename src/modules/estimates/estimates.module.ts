import { Module } from '@nestjs/common';
import { BoqModule } from '../boq/boq.module';
import { MaterialsModule } from '../materials/materials.module';
import { PaymentsModule } from '../payments/payments.module';
import { EstimatesController } from './estimates.controller';
import { EstimatesService } from './estimates.service';

@Module({
  imports: [MaterialsModule, BoqModule, PaymentsModule],
  controllers: [EstimatesController],
  providers: [EstimatesService],
})
export class EstimatesModule {}
