import { Global, Module } from '@nestjs/common';
import { EffectiveAccessResolver } from './effective-access-resolver.service';
import { OrganizationMembershipService } from './organization-membership.service';
import { ProjectAccessResolver } from './project-access-resolver.service';
import { ProjectRoleResolver } from './project-role-resolver.service';

@Global()
@Module({
  providers: [
    ProjectRoleResolver,
    ProjectAccessResolver,
    OrganizationMembershipService,
    EffectiveAccessResolver,
  ],
  exports: [
    ProjectRoleResolver,
    ProjectAccessResolver,
    OrganizationMembershipService,
    EffectiveAccessResolver,
  ],
})
export class AuthorizationModule {}
