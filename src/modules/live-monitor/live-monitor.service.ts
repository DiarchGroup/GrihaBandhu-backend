import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';

@Injectable()
export class LiveMonitorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectsService: ProjectsService,
  ) {}

  async getLiveMonitorForProject(projectId: string, organizationId: string) {
    const project = await this.projectsService.findOneForOrganization(
      projectId,
      organizationId,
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
