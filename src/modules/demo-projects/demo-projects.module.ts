import { Module } from '@nestjs/common';
import { ProjectsModule } from '../projects/projects.module';
import { DemoProjectsController } from './demo-projects.controller';
import { DemoProjectsService } from './demo-projects.service';

// WorkosService, OrganizationMembershipService, AuditLogService,
// PrismaService, and OTP_PROVIDER are all @Global() already. ProjectsModule
// is imported only for its exported ProjectsService (createDemoProject).
@Module({
  imports: [ProjectsModule],
  controllers: [DemoProjectsController],
  providers: [DemoProjectsService],
})
export class DemoProjectsModule {}
