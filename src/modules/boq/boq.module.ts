import { Module } from '@nestjs/common';
import { MaterialsModule } from '../materials/materials.module';
import { BoqController } from './boq.controller';
import { BoqService } from './boq.service';

@Module({
  imports: [MaterialsModule],
  controllers: [BoqController],
  providers: [BoqService],
})
export class BoqModule {}
