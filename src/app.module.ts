import { ContractorsModule } from './modules/contractors/contractors.module';
import { ServicePackagesModule } from './modules/service-packages/service-packages.module';
import { OperationsModule } from './modules/operations/operations.module';
import { ProjectWorkflowsModule } from './modules/project-workflows/project-workflows.module';
import { RateLimitModule } from './infrastructure/rate-limit/rate-limit.module';
import { PostgresThrottlerStorage } from './infrastructure/rate-limit/postgres-throttler.storage';
import { DocumentsModule } from './modules/documents/documents.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AccountModule } from './modules/account/account.module';
import { Module, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { OrganizationRbacGuard } from './common/guards/organization-rbac.guard';
import { PlatformAdminGuard } from './common/guards/platform-admin.guard';
import { ProjectRbacGuard } from './common/guards/project-rbac.guard';
import { ConfigModule } from './config/config.module';
import { AiModule } from './infrastructure/ai/ai.module';
import { AuditLogModule } from './infrastructure/audit/audit-log.module';
import { AuthorizationModule } from './infrastructure/authorization/authorization.module';
import { PrismaModule } from './infrastructure/prisma/prisma.module';
import { OtpModule } from './infrastructure/otp/otp.module';
import { StorageModule } from './infrastructure/storage/storage.module';
import { TenancyModule } from './infrastructure/tenancy/tenancy.module';
import { WorkosModule } from './infrastructure/workos/workos.module';
import { AiPlannerModule } from './modules/ai-planner/ai-planner.module';
import { AuthModule } from './modules/auth/auth.module';
import { AuthGuard } from './modules/auth/guards/auth.guard';
import { ContactModule } from './modules/contact/contact.module';
import { FranchiseModule } from './modules/franchise/franchise.module';
import { HealthModule } from './modules/health/health.module';
import { BoqModule } from './modules/boq/boq.module';
import { DesignsModule } from './modules/designs/designs.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { DemoProjectsModule } from './modules/demo-projects/demo-projects.module';
import { EstimatesModule } from './modules/estimates/estimates.module';
import { LiveMonitorModule } from './modules/live-monitor/live-monitor.module';
import { GstRatesModule } from './modules/gst-rates/gst-rates.module';
import { MaterialsModule } from './modules/materials/materials.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { ProjectMembersModule } from './modules/project-members/project-members.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { RolesModule } from './modules/roles/roles.module';
import { SuppliersModule } from './modules/suppliers/suppliers.module';
import { UserActionModule } from './modules/user-action/user-action.module';
import { UsersModule } from './modules/users/users.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';
import { MilestonesModule } from './modules/milesstones/milestones.module';
import { SiteLogsModule } from './modules/site-logs/site-logs.module';
@Module({
  imports: [
    ConfigModule,
    OperationsModule,
    ContractorsModule,
    ServicePackagesModule,
    ProjectWorkflowsModule,
    DocumentsModule,
    NotificationsModule,
    AccountModule,
    ThrottlerModule.forRootAsync({
      imports: [RateLimitModule],
      inject: [PostgresThrottlerStorage],
      useFactory: (storage: PostgresThrottlerStorage) => ({
        throttlers: [{ ttl: 60000, limit: 100 }],
        storage,
      }),
    }),
    PrismaModule,
    WorkosModule,
    TenancyModule,
    AuthorizationModule,
    AuditLogModule,
    AiModule,
    StorageModule,
    OtpModule,
    HealthModule,
    AuthModule,
    UserActionModule,
    UsersModule,
    OrganizationsModule,
    WebhooksModule,
    ContactModule,
    FranchiseModule,
    ProjectsModule,
    DemoProjectsModule,
    ProjectMembersModule,
    RolesModule,
    MaterialsModule,
    SuppliersModule,
    GstRatesModule,
    BoqModule,
    EstimatesModule,
    DesignsModule,
    PaymentsModule,
    LiveMonitorModule,
    SiteLogsModule,
    DashboardModule,
    AiPlannerModule,
    MilestonesModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PlatformAdminGuard },
    { provide: APP_GUARD, useClass: OrganizationRbacGuard },
    { provide: APP_GUARD, useClass: ProjectRbacGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    },
  ],
})
export class AppModule {}
