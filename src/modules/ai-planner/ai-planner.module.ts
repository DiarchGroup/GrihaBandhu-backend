import { Module } from '@nestjs/common';
import { ProjectsModule } from '../projects/projects.module';
import { AiPlannerController } from './ai-planner.controller';
import { AiPlannerService } from './ai-planner.service';

@Module({
  imports: [ProjectsModule],
  controllers: [AiPlannerController],
  providers: [AiPlannerService],
})
export class AiPlannerModule {}
