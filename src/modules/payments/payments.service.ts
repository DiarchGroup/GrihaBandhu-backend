import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreatePaymentIntentDto } from './dto/create-payment-intent.dto';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projectAccessResolver: ProjectAccessResolver,
    private readonly auditLogService: AuditLogService,
  ) {}

  async getPaymentsForProject(projectId: string, scope: ProjectAccessScope) {
    await this.projectAccessResolver.getAccessibleProject(projectId, scope);

    const milestones = await this.prisma.payment_milestones.findMany({
      where: { project_id: projectId },
      orderBy: { sort_order: 'asc' },
    });

    const paidTotal = milestones
      .filter((m) => m.status === 'Paid')
      .reduce((sum, m) => sum + m.amount_inr, 0);
    const scheduleTotal = milestones.reduce((sum, m) => sum + m.amount_inr, 0);
    const dueMilestone = milestones.find((m) => m.status === 'Due');

    return {
      milestones,
      paidTotal,
      scheduleTotal,
      dueMilestone: dueMilestone ?? null,
    };
  }

  async createIntent(
    projectId: string,
    scope: ProjectAccessScope,
    dto: CreatePaymentIntentDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    const milestone = dto.milestoneId
      ? await this.prisma.payment_milestones.findFirst({
          where: { id: dto.milestoneId, project_id: projectId },
        })
      : await this.prisma.payment_milestones.findFirst({
          where: { project_id: projectId, status: 'Due' },
          orderBy: { sort_order: 'asc' },
        });

    if (!milestone) {
      throw new NotFoundException('No matching payment milestone found');
    }
    if (milestone.status === 'Locked') {
      throw new BadRequestException(
        'This payment milestone is locked and cannot be paid yet',
      );
    }

    const intent = await this.prisma.payment_intents.create({
      data: {
        id: `intent_${randomUUID()}`,
        project_id: projectId,
        payment_milestone_id: milestone.id,
        amount_inr: milestone.amount_inr,
        method: dto.method,
        status: 'Pending',
        created_at: new Date().toISOString(),
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'payment_intent.create',
      resourceType: 'payment_intents',
      resourceId: intent.id,
      afterJson: intent,
    });

    return intent;
  }
}
