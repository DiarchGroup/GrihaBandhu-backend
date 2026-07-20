import { Injectable } from '@nestjs/common';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

@Injectable()
export class LiveMonitorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
  ) {}

  async getLiveMonitorForProject(projectId: string, scope: ProjectAccessScope) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    const [cameras, activityLogs] = await Promise.all([
      this.prisma.site_cameras.findMany({
        where: { project_id: projectId },
        orderBy: { sort_order: 'asc' },
      }),
      this.prisma.site_activity_logs.findMany({
        where: { project_id: projectId },
        orderBy: { sort_order: 'asc' },
      }),
    ]);

    // Worker-attendance-derived stats (workers today, photos today, etc.)
    // are intentionally not included here — there is no real data source
    // for them yet (no daily-logs/attendance feature exists in this
    // backend). The old repo hardcoded these; that is not carried forward.
    return {
      daysOnSite: project.days_on_site,
      cameras,
      activityLogs,
    };
  }
}
