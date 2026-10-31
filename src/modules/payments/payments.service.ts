import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  payment_intents,
  payment_milestones,
  projects,
} from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { ProjectAccessScope } from '../../infrastructure/authorization/project-access-scope';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreatePaymentIntentDto } from './dto/create-payment-intent.dto';
import { CreatePaymentMilestoneDto } from './dto/create-payment-milestone.dto';
import { UpdatePaymentMilestoneDto } from './dto/update-payment-milestone.dto';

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

  async createMilestone(
    projectId: string,
    scope: ProjectAccessScope,
    dto: CreatePaymentMilestoneDto,
    actorUserId?: string,
    client?: Prisma.TransactionClient,
  ) {
    // A transaction is supplied only by an already-scoped estimate approval.
    const project = client
      ? await client.projects.findUniqueOrThrow({ where: { id: projectId } })
      : await this.projectAccessResolver.getAccessibleProject(projectId, scope);
    const execute = async (tx: Prisma.TransactionClient) => {
      const maxSortOrder = await tx.payment_milestones.aggregate({
        where: { project_id: projectId },
        _max: { sort_order: true },
      });

      const milestone = await tx.payment_milestones.create({
        data: {
          id: `pm_${randomUUID()}`,
          project_id: projectId,
          label: dto.label,
          date_label: dto.dateLabel,
          amount_inr: dto.amountInr,
          status: dto.status ?? 'Locked',
          certification_note: dto.certificationNote ?? '',
          sort_order: dto.sortOrder ?? (maxSortOrder._max.sort_order ?? 0) + 1,
        },
      });

      await this.auditLogService.record(
        {
          actorUserId,
          organizationId: project.organization_id,
          projectId,
          action: 'payment_milestone.create',
          resourceType: 'payment_milestones',
          resourceId: milestone.id,
          afterJson: milestone,
        },
        tx,
      );

      return milestone;
    };
    return client ? execute(client) : this.prisma.$transaction(execute);
  }

  async updateMilestone(
    projectId: string,
    scope: ProjectAccessScope,
    milestoneId: string,
    dto: UpdatePaymentMilestoneDto,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    const milestone = await this.prisma.payment_milestones.findFirst({
      where: { id: milestoneId, project_id: projectId },
    });
    if (!milestone) {
      throw new NotFoundException(
        `Payment milestone ${milestoneId} not found in project ${projectId}`,
      );
    }

    // Paid is only ever reached through confirmIntent, which keeps the
    // payment_intent, receipt, and projects.amount_paid_inr consistent with
    // it — so once a milestone is Paid, its amount and status are locked from
    // this endpoint. Cosmetic fields (label, date label, note, order) stay
    // editable.
    if (
      milestone.status === 'Paid' &&
      (dto.amountInr !== undefined || dto.status !== undefined)
    ) {
      throw new BadRequestException(
        'This milestone has already been paid; its amount and status can only change through the payment confirmation flow',
      );
    }

    const updated = await this.prisma.payment_milestones.update({
      where: { id: milestoneId },
      data: {
        label: dto.label,
        date_label: dto.dateLabel,
        amount_inr: dto.amountInr,
        status: dto.status,
        certification_note: dto.certificationNote,
        sort_order: dto.sortOrder,
      },
    });

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'payment_milestone.update',
      resourceType: 'payment_milestones',
      resourceId: milestoneId,
      beforeJson: milestone,
      afterJson: updated,
    });

    return updated;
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
    if (milestone.status !== 'Due') {
      throw new BadRequestException(
        'This payment milestone is not open for payment',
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

  async confirmIntent(
    projectId: string,
    intentId: string,
    scope: ProjectAccessScope,
    actorUserId?: string,
  ) {
    const project = await this.projectAccessResolver.getAccessibleProject(
      projectId,
      scope,
    );

    const intent = await this.prisma.payment_intents.findFirst({
      where: { id: intentId, project_id: projectId },
    });
    if (!intent) {
      throw new NotFoundException(
        `Payment intent ${intentId} not found in project ${projectId}`,
      );
    }

    const result = await this.settleIntent(project, intent);

    await this.auditLogService.record({
      actorUserId,
      organizationId: project.organization_id,
      projectId,
      action: 'payment_intent.confirm',
      resourceType: 'payment_intents',
      resourceId: intentId,
      beforeJson: intent,
      afterJson: result.intent,
    });

    return result;
  }

  // The only settlement path today is this manual confirm flow. A future
  // gateway webhook (after verifying its own signature, a separate concern
  // from project-level RBAC) should call this same method rather than
  // duplicating the transaction — it's the single place that keeps the
  // intent, milestone, receipt, and project budget consistent with each
  // other, regardless of what triggered the confirmation.
  private async settleIntent(project: projects, intent: payment_intents) {
    return this.prisma.$transaction(async (tx) => {
      const confirmedAt = new Date().toISOString();

      // Atomic claim: only one caller can flip a given Pending intent, so
      // concurrent double-confirmation is rejected here rather than raced.
      const confirmation = await tx.payment_intents.updateMany({
        where: { id: intent.id, project_id: project.id, status: 'Pending' },
        data: { status: 'Confirmed', confirmed_at: confirmedAt },
      });
      if (confirmation.count === 0) {
        throw new BadRequestException(
          'This payment intent is not pending confirmation',
        );
      }

      const currentProject = await tx.projects.findUniqueOrThrow({
        where: { id: project.id },
      });
      if (
        currentProject.amount_paid_inr + intent.amount_inr >
        currentProject.total_budget_inr
      ) {
        throw new BadRequestException(
          'This payment would exceed the project total budget',
        );
      }

      // Lock/claim the project balance before counting receipts. This serializes
      // settlement per project and prevents two different intents overspending.
      const budgetClaim = await tx.projects.updateMany({
        where: {
          id: project.id,
          total_budget_inr: currentProject.total_budget_inr,
          amount_paid_inr: {
            lte: currentProject.total_budget_inr - intent.amount_inr,
          },
        },
        data: {
          amount_paid_inr: { increment: intent.amount_inr },
          last_updated_at: confirmedAt,
        },
      });
      if (budgetClaim.count !== 1)
        throw new BadRequestException(
          'Project balance changed; refresh before confirming this payment',
        );

      let milestone: payment_milestones | null = null;
      if (intent.payment_milestone_id) {
        const milestoneClaim = await tx.payment_milestones.updateMany({
          where: {
            id: intent.payment_milestone_id,
            project_id: project.id,
            status: 'Due',
            amount_inr: intent.amount_inr,
          },
          data: { status: 'Paid' },
        });
        if (milestoneClaim.count !== 1)
          throw new BadRequestException(
            'This milestone is no longer due for this amount',
          );
        milestone = await tx.payment_milestones.findFirstOrThrow({
          where: { id: intent.payment_milestone_id, project_id: project.id },
        });
      }

      const receiptCount = await tx.receipts.count({
        where: { project_id: project.id },
      });
      const receiptNumber = `RCPT-${String(receiptCount + 1).padStart(4, '0')}`;
      const receipt = await tx.receipts.create({
        data: {
          id: `receipt_${randomUUID()}`,
          project_id: project.id,
          payment_intent_id: intent.id,
          receipt_number: receiptNumber,
          amount_inr: intent.amount_inr,
          html: this.buildReceiptHtml({
            projectName: project.project_name,
            milestoneLabel: milestone?.label ?? 'Payment',
            amountInr: intent.amount_inr,
            receiptNumber,
            confirmedAt,
          }),
          created_at: confirmedAt,
        },
      });

      const updatedIntent = await tx.payment_intents.findUniqueOrThrow({
        where: { id: intent.id },
      });

      return { intent: updatedIntent, milestone, receipt };
    });
  }

  private buildReceiptHtml(input: {
    projectName: string;
    milestoneLabel: string;
    amountInr: number;
    receiptNumber: string;
    confirmedAt: string;
  }): string {
    return `<div>
  <h2>Payment Receipt ${input.receiptNumber}</h2>
  <p>Project: ${input.projectName}</p>
  <p>Milestone: ${input.milestoneLabel}</p>
  <p>Amount: &#8377;${input.amountInr}</p>
  <p>Confirmed: ${input.confirmedAt}</p>
</div>`;
  }
}
