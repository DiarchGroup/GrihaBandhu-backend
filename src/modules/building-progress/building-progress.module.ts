import { Module } from '@nestjs/common';
import { BuildingProgressController } from './building-progress.controller';
import { BuildingProgressService } from './building-progress.service';

@Module({
    controllers: [BuildingProgressController],
    providers: [BuildingProgressService],
    exports: [BuildingProgressService],
})
export class BuildingProgressModule {
}
