import { NotificationsModule } from '../notifications/notifications.module';
import { PlannerJobsController } from './planner-jobs.controller';
import { PlannerJobsService } from './planner-jobs.service';
import { Module } from '@nestjs/common';
import { AiPlannerController } from './ai-planner.controller';
import { AiPlannerService } from './ai-planner.service';

@Module({
  imports: [NotificationsModule],
  controllers: [AiPlannerController, PlannerJobsController],
  providers: [AiPlannerService, PlannerJobsService],
})
export class AiPlannerModule {}
