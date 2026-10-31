import {
  ContractorRosterController,
  ContractorPlansController,
} from '../../src/modules/contractors/contractors.controller';
import { ContractorsService } from '../../src/modules/contractors/contractors.service';
import { ServicePackagesController } from '../../src/modules/service-packages/service-packages.controller';
import { ServicePackagesService } from '../../src/modules/service-packages/service-packages.service';
import {
  AccountErasureController,
  PrivacyErasureController,
} from '../../src/modules/account/account-erasure.controller';
import { AccountErasureService } from '../../src/modules/account/account-erasure.service';
import { EstimatesController } from '../../src/modules/estimates/estimates.controller';
import { EstimatesService } from '../../src/modules/estimates/estimates.service';
import { FloorPlanEstimatorService } from '../../src/modules/estimates/floor-plan-estimator.service';
import { MaterialsService } from '../../src/modules/materials/materials.service';
import { BoqCalculatorService } from '../../src/modules/boq/boq-calculator.service';
import { BoqTotalsService } from '../../src/modules/boq/boq-totals.service';
import { GstCalculatorService } from '../../src/modules/boq/gst-calculator.service';
import { GstRatesService } from '../../src/modules/gst-rates/gst-rates.service';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { OperationsController } from '../../src/modules/operations/operations.controller';
import { OperationsService } from '../../src/modules/operations/operations.service';
import {
  ProjectWorkflowsController,
  FranchiseReviewController,
} from '../../src/modules/project-workflows/project-workflows.controller';
import { ProjectWorkflowsService } from '../../src/modules/project-workflows/project-workflows.service';
import { FranchiseController } from '../../src/modules/franchise/franchise.controller';
import { FranchiseService } from '../../src/modules/franchise/franchise.service';
import { requestDiagnostics } from '../../src/infrastructure/diagnostics/request-diagnostics.middleware';
import { MilestonesController } from '../../src/modules/milesstones/milestones.controller';
import { MilestonesService } from '../../src/modules/milesstones/milestones.service';
import { OrganizationMembershipService } from '../../src/infrastructure/authorization/organization-membership.service';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  ServiceUnavailableException,
  UnauthorizedException,
  ValidationPipe,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import {
  PERMISSION_CATALOG,
  ROLE_CATALOG,
  ROLES,
  PERMISSIONS,
} from '../../src/common/constants/permissions';
import { CurrentUser } from '../../src/common/decorators/current-user.decorator';
import { RequireProjectPermission } from '../../src/common/decorators/project-permissions.decorator';
import type { AuthenticatedUser } from '../../src/common/interfaces/authenticated-user.interface';
import { PlatformAdminGuard } from '../../src/common/guards/platform-admin.guard';
import { OrganizationRbacGuard } from '../../src/common/guards/organization-rbac.guard';
import { ProjectRbacGuard } from '../../src/common/guards/project-rbac.guard';
import { PrismaService } from '../../src/infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../src/infrastructure/audit/audit-log.service';
import { ProjectAccessResolver } from '../../src/infrastructure/authorization/project-access-resolver.service';
import { ProjectRoleResolver } from '../../src/infrastructure/authorization/project-role-resolver.service';
import { EffectiveAccessResolver } from '../../src/infrastructure/authorization/effective-access-resolver.service';
import { resolveProjectAccessScope } from '../../src/infrastructure/authorization/project-access-scope';
import { LocalDiskStorage } from '../../src/infrastructure/storage/local-disk.storage';
import {
  OBJECT_STORAGE,
  type ObjectStorage,
} from '../../src/infrastructure/storage/object-storage.interface';
import {
  AI_PROVIDER,
  type AiProvider,
} from '../../src/infrastructure/ai/ai-provider.interface';
import {
  DocumentsController,
  DocumentOverviewController,
} from '../../src/modules/documents/documents.controller';
import { DocumentsService } from '../../src/modules/documents/documents.service';
import { NotificationsController } from '../../src/modules/notifications/notifications.controller';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { AccountController } from '../../src/modules/account/account.controller';
import { AccountService } from '../../src/modules/account/account.service';
import { AiPlannerController } from '../../src/modules/ai-planner/ai-planner.controller';
import { AiPlannerService } from '../../src/modules/ai-planner/ai-planner.service';
import { PlannerJobsController } from '../../src/modules/ai-planner/planner-jobs.controller';
import { PlannerJobsService } from '../../src/modules/ai-planner/planner-jobs.service';
import { UserActionController } from '../../src/modules/user-action/user-action.controller';
import { UserActionService } from '../../src/modules/user-action/user-action.service';
export const fixtureIds = {
  org: 'wf-org-a',
  otherOrg: 'wf-org-b',
  project: 'wf-project-a',
  otherProject: 'wf-project-b',
  owner: 'wf-owner',
  staff: 'wf-staff',
  reviewer: 'wf-reviewer',
  other: 'wf-other',
  platform: 'wf-platform',
};
export const fixturePng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9EkAAAAASUVORK5CYII=',
  'base64',
);
export type FixtureActor =
  'owner' | 'staff' | 'reviewer' | 'other' | 'platform';
export function actor(role: FixtureActor): AuthenticatedUser {
  return {
    id: fixtureIds[role],
    email: `${role}@workflow-fixture.example`,
    roles: [],
    organizationId: role === 'other' ? fixtureIds.otherOrg : fixtureIds.org,
    orgRoles: [role === 'staff' ? 'admin' : 'member'],
    orgPermissions: role === 'staff' ? [PERMISSIONS.PROJECT_CREATE] : [],
    isPlatformAdmin: role === 'platform',
  };
}
export class FixtureControl {
  resetDatabase?: () => Promise<void>;
  seedWorkflow?: () => Promise<{
    estimateId: string;
    estimateVersionId: string;
  }>;
  planCalls = 0;
  drawingCalls = 0;
  failPut = false;
  failProvider = false;
  delayMs = 100;
  hold: Promise<void> | null = null;
  reset() {
    this.planCalls = 0;
    this.drawingCalls = 0;
    this.failPut = false;
    this.failProvider = false;
    this.delayMs = 100;
    this.hold = null;
  }
}
@Controller()
class FixtureReadController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ProjectAccessResolver,
    private readonly effective: EffectiveAccessResolver,
    private readonly control: FixtureControl,
  ) {}
  @Get('health') health() {
    return { status: 'ok', fixture: true };
  }
  @Get('auth/me') async me(@CurrentUser() user: AuthenticatedUser) {
    const profile = await this.prisma.users.findUniqueOrThrow({
      where: { id: user.id },
    });
    return {
      id: user.id,
      email: user.email,
      name: profile.name,
      organizationId: user.organizationId,
      orgRoles: user.orgRoles,
      isPlatformAdmin: user.isPlatformAdmin,
      skipLandingPage: profile.skip_landing_page,
    };
  }
  @Get('projects/mine') mine(@CurrentUser() user: AuthenticatedUser) {
    return this.prisma.projects.findMany({
      where: { organization_id: user.organizationId },
    });
  }
  @Get('projects/:projectId/me')
  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  meProject(
    @Param('projectId') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.effective.getEffectiveAccess(user, id);
  }
  @Get('projects/:projectId')
  @RequireProjectPermission(PERMISSIONS.PROJECT_VIEW)
  project(
    @Param('projectId') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.access.getAccessibleProject(
      id,
      resolveProjectAccessScope(user),
    );
  }
  @Get('user-action/session/current') current() {
    return {};
  }
  // These fixture controls exist only in the explicitly isolated test server.
  @Post('fixture/reset') async resetFixture() {
    await this.control.resetDatabase?.();
    return { fixture: true };
  }
  @Post('fixture/workflow-seed') seedWorkflow() {
    return this.control.seedWorkflow?.();
  }
  @Get('fixture/stats') stats() {
    return {
      planCalls: this.control.planCalls,
      drawingCalls: this.control.drawingCalls,
    };
  }
  @Post('fixture/options') options(
    @Body()
    raw: {
      delayMs?: number;
      failPut?: boolean;
      failProvider?: boolean;
    },
  ) {
    if (raw.delayMs !== undefined)
      this.control.delayMs = Math.min(5000, Math.max(0, raw.delayMs));
    this.control.failPut = raw.failPut === true;
    this.control.failProvider = raw.failProvider === true;
    return { fixture: true };
  }
}
export async function createWorkflowsFixture(url: string, runWorker = false) {
  const parsed = new URL(url);
  if (
    !['localhost', '127.0.0.1'].includes(parsed.hostname) ||
    parsed.port !== '5439' ||
    parsed.pathname !== '/grihabandhu_fixture'
  )
    throw new Error(
      'Workflow fixtures require the explicitly disposable localhost:5439/grihabandhu_fixture database',
    );
  const storageRoot = await mkdtemp(join(tmpdir(), 'gb-workflow-files-'));
  const config = new ConfigService({
    database: { url },
    storage: { localRoot: storageRoot },
    app: { nodeEnv: 'test' },
    plannerJobs: { workerEnabled: runWorker },
  });
  const disk = new LocalDiskStorage(config);
  await disk.onModuleInit();
  const control = new FixtureControl();
  const storage: ObjectStorage = {
    put: async (key, data) => {
      if (control.failPut) {
        control.failPut = false;
        throw new Error('Fixture storage unavailable');
      }
      return disk.put(key, data);
    },
    openRead: (key) => disk.openRead(key),
    remove: (key) => disk.remove(key),
  };
  const provider: AiProvider = {
    chat: () => Promise.resolve('Fixture advice'),
    generatePlan: async () => {
      control.planCalls++;
      if (control.hold) await control.hold;
      await new Promise((resolve) => setTimeout(resolve, control.delayMs));
      if (control.failProvider)
        throw new ServiceUnavailableException('Fixture provider unavailable');
      return {
        summary: 'Fixture home plan saved through the durable worker.',
        rooms: [{ name: 'Bedroom', size: '10 x 12 ft', floor: 'Ground floor' }],
        floors: ['Ground floor'],
        extraInfo: '',
        estimatedCost: '',
        vastuScore: '',
        nextStep: '',
        floorPlans: [],
      };
    },
    generateDrawing: () => {
      control.drawingCalls++;
      return Promise.resolve(fixturePng.toString('base64'));
    },
  };
  const module = await Test.createTestingModule({
    controllers: [
      FixtureReadController,
      EstimatesController,
      OperationsController,
      ContractorRosterController,
      ContractorPlansController,
      ServicePackagesController,
      ProjectWorkflowsController,
      FranchiseReviewController,
      FranchiseController,
      MilestonesController,
      DocumentsController,
      DocumentOverviewController,
      NotificationsController,
      AccountController,
      AccountErasureController,
      PrivacyErasureController,
      AiPlannerController,
      PlannerJobsController,
      UserActionController,
    ],
    providers: [
      PrismaService,
      EstimatesService,
      FloorPlanEstimatorService,
      MaterialsService,
      BoqCalculatorService,
      BoqTotalsService,
      GstCalculatorService,
      GstRatesService,
      PaymentsService,
      OperationsService,
      ContractorsService,
      ServicePackagesService,
      ProjectWorkflowsService,
      FranchiseService,
      MilestonesService,
      AuditLogService,
      ProjectAccessResolver,
      ProjectRoleResolver,
      EffectiveAccessResolver,
      DocumentsService,
      NotificationsService,
      AccountService,
      AccountErasureService,
      AiPlannerService,
      PlannerJobsService,
      UserActionService,
      { provide: ConfigService, useValue: config },
      {
        provide: OrganizationMembershipService,
        useValue: {
          hasPermission: (userId: string) =>
            Promise.resolve(userId === fixtureIds.staff),
        },
      },
      { provide: OBJECT_STORAGE, useValue: storage },
      { provide: AI_PROVIDER, useValue: provider },
      { provide: FixtureControl, useValue: control },
    ],
  }).compile();
  const app: INestApplication<Server> = module.createNestApplication<
    INestApplication<Server>
  >({ logger: false });
  app.use(requestDiagnostics);
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.useGlobalGuards(
    {
      canActivate(context: ExecutionContext) {
        const req = context
          .switchToHttp()
          .getRequest<Request & { user: AuthenticatedUser }>();
        if (
          req.path.endsWith('/health') ||
          (req.method === 'POST' &&
            req.path.endsWith('/franchise/applications'))
        )
          return true;
        if (req.method === 'GET' && req.path.endsWith('/service-packages'))
          return true;
        const role = String(
          req.headers['x-fixture-actor'] ??
            /workflow_actor=(\w+)/.exec(req.headers.cookie ?? '')?.[1] ??
            '',
        );
        if (!['owner', 'staff', 'reviewer', 'other', 'platform'].includes(role))
          throw new UnauthorizedException();
        req.user = actor(role as FixtureActor);
        return true;
      },
    },
    new PlatformAdminGuard(new Reflector()),
    new OrganizationRbacGuard(new Reflector()),
    new ProjectRbacGuard(new Reflector(), module.get(EffectiveAccessResolver)),
  );
  const prisma = module.get(PrismaService);
  await prisma.$connect();
  await prisma.organizations.createMany({
    data: [
      { id: fixtureIds.org, name: 'Workflow fixture A' },
      { id: fixtureIds.otherOrg, name: 'Workflow fixture B' },
    ],
    skipDuplicates: true,
  });
  for (const role of [
    'owner',
    'staff',
    'reviewer',
    'other',
    'platform',
  ] as FixtureActor[])
    await prisma.users.upsert({
      where: { id: fixtureIds[role] },
      update: { in_app_notifications: true, analytics_enabled: true },
      create: {
        id: fixtureIds[role],
        email: `${role}@workflow-fixture.example`,
        name: `Fixture ${role}`,
      },
    });
  for (const permission of PERMISSION_CATALOG)
    await prisma.permissions.upsert({
      where: { id: permission.code },
      update: {},
      create: {
        id: permission.code,
        description: permission.description,
        category: permission.category,
      },
    });
  for (const role of ROLE_CATALOG) {
    await prisma.roles.upsert({
      where: { id: role.id },
      update: {},
      create: {
        id: role.id,
        name: role.name,
        description: role.description,
        scope: role.scope,
      },
    });
    for (const permission of role.permissions)
      await prisma.role_permissions.upsert({
        where: {
          role_id_permission_id: {
            role_id: role.id,
            permission_id: permission,
          },
        },
        update: {},
        create: { role_id: role.id, permission_id: permission },
      });
  }
  for (const [id, org] of [
    [fixtureIds.project, fixtureIds.org],
    [fixtureIds.otherProject, fixtureIds.otherOrg],
  ])
    await prisma.projects.upsert({
      where: { id },
      update: {},
      create: {
        id,
        organization_id: org,
        customer_name: 'Workflow customer',
        project_name: 'Workflow villa',
        location: 'Fixture city',
        progress_percent: 0,
        days_on_site: 0,
        days_remaining: 100,
        amount_paid_inr: 0,
        total_budget_inr: 0,
        last_updated_at: new Date().toISOString(),
        alert_text: '',
      },
    });
  for (const [userId, projectId, roleId] of [
    [fixtureIds.owner, fixtureIds.project, ROLES.CLIENT_HOMEOWNER],
    [fixtureIds.reviewer, fixtureIds.project, ROLES.ENGINEER_CONSULTANT],
    [fixtureIds.other, fixtureIds.otherProject, ROLES.CLIENT_HOMEOWNER],
  ])
    await prisma.user_project_roles.upsert({
      where: { id: `${userId}-assignment` },
      update: { revoked_at: null },
      create: {
        id: `${userId}-assignment`,
        user_id: userId,
        project_id: projectId,
        role_id: roleId,
        created_by: fixtureIds.staff,
      },
    });
  await app.init();
  async function reset() {
    control.reset();
    await prisma.service_package_versions.deleteMany({});
    await prisma.contractor_plans.deleteMany({
      where: { organization_id: { in: [fixtureIds.org, fixtureIds.otherOrg] } },
    });
    await prisma.contractor_roster.deleteMany({
      where: { organization_id: { in: [fixtureIds.org, fixtureIds.otherOrg] } },
    });
    await prisma.account_erasure_requests.deleteMany({
      where: { user_id: { in: Object.values(fixtureIds) } },
    });
    await prisma.franchise_reviews.deleteMany({});
    await prisma.franchise_applications.deleteMany({});
    await prisma.project_consultations.deleteMany({
      where: {
        project_id: { in: [fixtureIds.project, fixtureIds.otherProject] },
      },
    });
    await prisma.project_proposals.deleteMany({
      where: {
        project_id: { in: [fixtureIds.project, fixtureIds.otherProject] },
      },
    });
    await prisma.boq_lines.deleteMany({
      where: {
        project_id: { in: [fixtureIds.project, fixtureIds.otherProject] },
      },
    });
    await prisma.estimate_change_requests.deleteMany({
      where: {
        project_id: { in: [fixtureIds.project, fixtureIds.otherProject] },
      },
    });
    await prisma.estimate_versions.deleteMany({
      where: {
        project_id: { in: [fixtureIds.project, fixtureIds.otherProject] },
      },
    });
    await prisma.estimates.deleteMany({
      where: {
        project_id: { in: [fixtureIds.project, fixtureIds.otherProject] },
      },
    });
    await prisma.payment_milestones.deleteMany({
      where: {
        project_id: { in: [fixtureIds.project, fixtureIds.otherProject] },
      },
    });
    await prisma.milestones.deleteMany({
      where: {
        project_id: { in: [fixtureIds.project, fixtureIds.otherProject] },
      },
    });
    await prisma.user_project_roles.updateMany({
      where: {
        project_id: { in: [fixtureIds.project, fixtureIds.otherProject] },
      },
      data: { revoked_at: null },
    });
    await prisma.planner_jobs.deleteMany({
      where: {
        project_id: { in: [fixtureIds.project, fixtureIds.otherProject] },
      },
    });
    await prisma.project_documents.deleteMany({
      where: {
        project_id: { in: [fixtureIds.project, fixtureIds.otherProject] },
      },
    });
    await prisma.user_notifications.deleteMany({
      where: { user_id: { in: Object.values(fixtureIds) } },
    });
    await prisma.audit_logs.deleteMany({
      where: { actor_user_id: { in: Object.values(fixtureIds) } },
    });
    await prisma.user_activity_events.deleteMany({
      where: { user_id: { in: Object.values(fixtureIds) } },
    });
    await prisma.user_sessions.deleteMany({
      where: { user_id: { in: Object.values(fixtureIds) } },
    });
    const sessions = await prisma.planner_sessions.findMany({
      where: { project_id: fixtureIds.project },
      select: { id: true },
    });
    await prisma.planner_messages.deleteMany({
      where: { session_id: { in: sessions.map((s) => s.id) } },
    });
    await prisma.planner_images.deleteMany({
      where: { session_id: { in: sessions.map((s) => s.id) } },
    });
    await prisma.planner_sessions.deleteMany({
      where: { project_id: fixtureIds.project },
    });
    await prisma.users.updateMany({
      where: { id: { in: Object.values(fixtureIds) } },
      data: { analytics_enabled: true, in_app_notifications: true },
    });
  }
  control.seedWorkflow = async () => {
    const estimateId = 'wf-estimate-a';
    const estimateVersionId = 'wf-estimate-version-a';
    await prisma.estimates.upsert({
      where: { id: estimateId },
      update: {},
      create: {
        id: estimateId,
        project_id: fixtureIds.project,
        status: 'PUBLISHED',
        estimate_level: 'VERIFIED',
        published_at: new Date(),
        published_by: fixtureIds.staff,
      },
    });
    await prisma.estimate_versions.upsert({
      where: { id: estimateVersionId },
      update: {},
      create: {
        id: estimateVersionId,
        project_id: fixtureIds.project,
        estimate_id: estimateId,
        snapshot_version: 1,
        subtotal_inr: 10000,
        cgst_inr: 900,
        sgst_inr: 900,
        igst_inr: 0,
        gst_inr: 1800,
        grand_total_inr: 11800,
        items_snapshot_json: [],
        created_by: fixtureIds.staff,
      },
    });
    return { estimateId, estimateVersionId };
  };
  control.resetDatabase = reset;
  return {
    app,
    prisma,
    storage,
    control,
    jobs: module.get(PlannerJobsService),
    planner: module.get(AiPlannerService),
    reset,
    close: async () => {
      await app.close();
      await rm(storageRoot, { recursive: true, force: true });
    },
  };
}
