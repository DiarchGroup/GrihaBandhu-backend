import { Module } from '@nestjs/common';
import { ProjectsModule } from '../projects/projects.module';
import { DesignsController } from './designs.controller';
import { DesignsService } from './designs.service';

@Module({
  imports: [ProjectsModule],
  controllers: [DesignsController],
  providers: [DesignsService],
})
export class DesignsModule {}
