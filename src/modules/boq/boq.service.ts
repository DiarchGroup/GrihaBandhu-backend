import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

const GST_RATE = 0.18;

@Injectable()
export class BoqService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly auditLogService: AuditLogService,
  ) {}

  private async buildBoqResponse(projectId: string) {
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

  async getBoqForProject(projectId: string, scope: ProjectAccessScope) {
    // Confirms the project is accessible to the caller before touching any
    // of its child data.
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    return this.buildBoqResponse(projectId);
  }

  async updateLineQuantity(
    projectId: string,
    scope: ProjectAccessScope,
    lineId: string,
    quantity: number,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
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
      organizationId: project.organization_id,
      projectId,
      action: 'boq.update_quantity',
      resourceType: 'boq_lines',
      resourceId: lineId,
      afterJson: { quantity },
    });

    return this.buildBoqResponse(projectId);
  }
}
