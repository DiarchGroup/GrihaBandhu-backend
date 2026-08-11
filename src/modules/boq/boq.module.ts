import { Module } from '@nestjs/common';
import { MaterialsModule } from '../materials/materials.module';
import { BoqCalculatorService } from './boq-calculator.service';
import { BoqController } from './boq.controller';
import { BoqService } from './boq.service';

@Module({
  imports: [MaterialsModule],
  controllers: [BoqController],
  providers: [BoqService, BoqCalculatorService],
  exports: [BoqCalculatorService],
})
export class BoqModule {}
