import { Injectable } from '@nestjs/common';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { computeProjectSchedule } from '../projects/project-schedule.util';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
  ) {}

  async getSummaryForProject(projectId: string, scope: ProjectAccessScope) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    const [milestones, team, liveCameraCount, materialsCatalogCount] =
      await Promise.all([
        this.prisma.milestones.findMany({
          where: { project_id: projectId },
          orderBy: { sort_order: 'asc' },
        }),
        this.prisma.project_team.findMany({
          where: { project_id: projectId },
          orderBy: { sort_order: 'asc' },
        }),
        this.prisma.site_cameras.count({
          where: { project_id: projectId, status: 'online' },
        }),
        // Catalog is tenant-scoped; NULL organization_id rows are the shared
        // platform defaults every organization can see.
        this.prisma.materials.count({
          where: {
            OR: [
              { organization_id: project.organization_id },
              { organization_id: null },
            ],
          },
        }),
      ]);

    // When a start/end date is set, days on site / remaining are recomputed
    // live from today's date rather than the last-saved snapshot columns, so
    // they stay accurate without requiring another write to the project.
    const schedule =
      project.start_date && project.end_date
        ? computeProjectSchedule(
            project.start_date,
            project.end_date,
            new Date(),
          )
        : null;

    // No hardcoded "today report" or labor-count figures here — the old
    // repo fabricated those; this only returns what's actually in the DB.
    return {
      project: {
        id: project.id,
        customerName: project.customer_name,
        projectName: project.project_name,
        location: project.location,
        progressPercent: project.progress_percent,
        status: project.status,
        projectType: project.project_type,
        daysOnSite: schedule?.daysOnSite ?? project.days_on_site,
        daysRemaining: schedule?.daysRemaining ?? project.days_remaining,
        totalDurationDays: schedule?.totalDurationDays ?? null,
        startDate: project.start_date,
        endDate: project.end_date,
        amountPaidInr: project.amount_paid_inr,
        totalBudgetInr: project.total_budget_inr,
        budgetRemainingInr: project.total_budget_inr - project.amount_paid_inr,
        alertText: project.alert_text,
        lastUpdatedAt: project.last_updated_at,
      },
      milestones,
      team,
      liveCameraCount,
      materialsCatalogCount,
    };
  }
}
