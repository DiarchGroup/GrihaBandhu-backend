import { Module } from '@nestjs/common';
import {
  ProjectWorkflowsController,
  FranchiseReviewController,
} from './project-workflows.controller';
import { ProjectWorkflowsService } from './project-workflows.service';
@Module({
  controllers: [ProjectWorkflowsController, FranchiseReviewController],
  providers: [ProjectWorkflowsService],
})
export class ProjectWorkflowsModule {}
