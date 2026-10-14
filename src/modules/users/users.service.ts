import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { users } from '../../generated/prisma/client';
import { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import { OrganizationMembershipService } from '../../infrastructure/authorization/organization-membership.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
    private readonly organizationMembership: OrganizationMembershipService,
  ) {}

  async create(
    createUserDto: CreateUserDto,
    actorUserId?: string,
  ): Promise<users> {
    const existing = await this.prisma.users.findUnique({
      where: { email: createUserDto.email },
    });
    if (existing) {
      throw new ConflictException(
        `User with email ${createUserDto.email} already exists`,
      );
    }
    const created = await this.prisma.users.create({ data: createUserDto });
    await this.auditLogService.record({
      actorUserId,
      action: 'user.create',
      resourceType: 'users',
      resourceId: created.id,
      afterJson: created,
    });
    return created;
  }

  // Only this organization's users. Membership comes from WorkOS; users with a
  // project role here are included too, because an invited member gets a
  // project role (and a shadow row) before their WorkOS membership is active.
  async findAll(organizationId: string): Promise<users[]> {
    const memberIds =
      await this.organizationMembership.listActiveMemberIds(organizationId);
    return this.prisma.users.findMany({
      where: {
        OR: [
          { id: { in: memberIds } },
          {
            user_project_roles: {
              some: {
                revoked_at: null,
                projects: { organization_id: organizationId },
              },
            },
          },
        ],
      },
    });
  }

  async findOne(id: string): Promise<users> {
    const user = await this.prisma.users.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException(`User with id ${id} not found`);
    }
    return user;
  }

  async findByEmail(email: string): Promise<users | null> {
    return this.prisma.users.findUnique({ where: { email } });
  }

  async update(
    id: string,
    updateUserDto: UpdateUserDto,
    actorUserId?: string,
  ): Promise<users> {
    const before = await this.findOne(id);
    const updated = await this.prisma.users.update({
      where: { id },
      data: updateUserDto,
    });
    await this.auditLogService.record({
      actorUserId,
      action: 'user.update',
      resourceType: 'users',
      resourceId: id,
      beforeJson: before,
      afterJson: updated,
    });
    return updated;
  }

  /**
   * Update a user's lightweight preferences. Scoped to the user's own
   * record when called from controllers using the current user's id.
   */
  async updatePreferences(
    id: string,
    data: { skipLandingPage?: boolean },
    actorUserId?: string,
  ): Promise<users> {
    const before = await this.findOne(id);
    const updated = await this.prisma.users.update({
      where: { id },
      data: {
        ...(data.skipLandingPage === undefined
          ? {}
          : { skip_landing_page: data.skipLandingPage }),
      },
    });
    await this.auditLogService.record({
      actorUserId,
      action: 'user.update.preferences',
      resourceType: 'users',
      resourceId: id,
      beforeJson: before,
      afterJson: updated,
    });
    return updated;
  }

  async remove(id: string, actorUserId?: string): Promise<users> {
    const before = await this.findOne(id);
    const removed = await this.prisma.users.delete({ where: { id } });
    await this.auditLogService.record({
      actorUserId,
      action: 'user.delete',
      resourceType: 'users',
      resourceId: id,
      beforeJson: before,
    });
    return removed;
  }

  upsertFromWorkos(data: {
    id: string;
    email: string;
    name: string | null;
  }): Promise<users> {
    return this.prisma.users.upsert({
      where: { id: data.id },
      update: { email: data.email, name: data.name },
      create: { id: data.id, email: data.email, name: data.name },
    });
  }

  async removeByIdIfExists(id: string): Promise<void> {
    await this.prisma.users.deleteMany({ where: { id } });
  }

  // Insert-if-missing only — unlike upsertFromWorkos, never overwrites an
  // existing row's name. Used when a caller only needs the FK satisfied
  // (e.g. before granting a project role to a user whose own user.created
  // webhook may not have landed yet) and has no reliable name to write.
  async ensureShadowRow(data: { id: string; email: string }): Promise<void> {
    await this.prisma.users.createMany({
      data: [{ id: data.id, email: data.email, name: null }],
      skipDuplicates: true,
    });
  }
}
