import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ProjectsService } from '../projects/projects.service';

const GST_RATE = 0.18;

@Injectable()
export class BoqService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectsService: ProjectsService,
    private readonly auditLogService: AuditLogService,
  ) {}

  async getBoqForProject(projectId: string, organizationId: string) {
    // Confirms the project belongs to the caller's organization before
    // touching any of its child data.
    await this.projectsService.findOneForOrganization(
      projectId,
      organizationId,
    );

    const lines = await this.prisma.boq_lines.findMany({
      where: { project_id: projectId },
      orderBy: { sort_order: 'asc' },
    });

    const subtotal = lines.reduce(
      (sum, line) => sum + line.quantity * line.unit_rate_inr,
      0,
    );
    const gst = Math.round(subtotal * GST_RATE);
    const grandTotal = subtotal + gst;

    return { lines, subtotal, gst, grandTotal };
  }

  async updateLineQuantity(
    projectId: string,
    organizationId: string,
    lineId: string,
    quantity: number,
    actorUserId?: string,
  ) {
    await this.projectsService.findOneForOrganization(
      projectId,
      organizationId,
    );

    const result = await this.prisma.boq_lines.updateMany({
      where: { id: lineId, project_id: projectId },
      data: { quantity },
    });
    if (result.count === 0) {
      throw new NotFoundException(
        `BOQ line ${lineId} not found in project ${projectId}`,
      );
    }

    await this.auditLogService.record({
      actorUserId,
      organizationId,
      projectId,
      action: 'boq.update_quantity',
      resourceType: 'boq_lines',
      resourceId: lineId,
      afterJson: { quantity },
    });

    return this.getBoqForProject(projectId, organizationId);
  }
}
