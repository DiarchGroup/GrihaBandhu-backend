import { Injectable } from '@nestjs/common';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { toDbDate, todayIst } from '../site-logs/site-log-date';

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

    const [cameras, activityLogs, todaysLogs] = await Promise.all([
      this.prisma.site_cameras.findMany({
        where: { project_id: projectId },
        orderBy: { sort_order: 'asc' },
      }),
      this.prisma.site_activity_logs.findMany({
        where: { project_id: projectId },
        orderBy: { sort_order: 'asc' },
      }),
      this.prisma.site_logs.findMany({
        where: { project_id: projectId, log_date: toDbDate(todayIst()) },
        orderBy: { created_at: 'desc' },
        select: { labour_count: true, photo_keys: true },
      }),
    ]);

    // Headcount is a snapshot, so the latest log that reported one wins
    // (summing would double-count a second log the same day). Photos add up.
    // Null means nobody has reported a headcount today.
    const workersToday =
      todaysLogs.find((log) => log.labour_count !== null)?.labour_count ?? null;
    const photosToday = todaysLogs.reduce(
      (sum, log) => sum + log.photo_keys.length,
      0,
    );

    return {
      daysOnSite: project.days_on_site,
      cameras,
      activityLogs,
      workersToday,
      photosToday,
    };
  }
}
