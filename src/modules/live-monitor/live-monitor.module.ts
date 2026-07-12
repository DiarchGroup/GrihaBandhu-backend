import { Module } from '@nestjs/common';
import { ProjectsModule } from '../projects/projects.module';
import { LiveMonitorController } from './live-monitor.controller';
import { LiveMonitorService } from './live-monitor.service';

@Module({
  imports: [ProjectsModule],
  controllers: [LiveMonitorController],
  providers: [LiveMonitorService],
})
export class LiveMonitorModule {}
