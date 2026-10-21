import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

interface RecordAuditLogInput {
  actorUserId?: string;
  organizationId?: string;
  projectId?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  beforeJson?: unknown;
  afterJson?: unknown;
  ipAddress?: string;
}

@Injectable()
export class AuditLogService {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    input: RecordAuditLogInput,
    client: Pick<PrismaService, 'audit_logs'> = this.prisma,
  ): Promise<void> {
    await client.audit_logs.create({
      data: {
        id: randomUUID(),
        actor_user_id: input.actorUserId,
        organization_id: input.organizationId,
        project_id: input.projectId,
        action: input.action,
        resource_type: input.resourceType,
        resource_id: input.resourceId,
        before_json: this.toJsonValue(input.beforeJson),
        after_json: this.toJsonValue(input.afterJson),
        ip_address: input.ipAddress,
      },
    });
  }

  private toJsonValue(value: unknown): Prisma.InputJsonValue | undefined {
    if (value === undefined) {
      return undefined;
    }
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }
}
