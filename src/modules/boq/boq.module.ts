import { Module } from '@nestjs/common';
import { GstRatesModule } from '../gst-rates/gst-rates.module';
import { MaterialsModule } from '../materials/materials.module';
import { BoqCalculatorService } from './boq-calculator.service';
import { BoqTotalsService } from './boq-totals.service';
import { BoqController } from './boq.controller';
import { BoqService } from './boq.service';
import { GstCalculatorService } from './gst-calculator.service';

@Module({
  imports: [MaterialsModule, GstRatesModule],
  controllers: [BoqController],
  providers: [
    BoqService,
    BoqCalculatorService,
    GstCalculatorService,
    BoqTotalsService,
  ],
  exports: [BoqCalculatorService, GstCalculatorService, BoqTotalsService],
})
export class BoqModule {}
