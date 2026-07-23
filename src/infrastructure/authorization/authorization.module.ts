import { Global, Module } from '@nestjs/common';
import { OrganizationMembershipService } from './organization-membership.service';
import { ProjectAccessResolver } from './project-access-resolver.service';
import { ProjectRoleResolver } from './project-role-resolver.service';

@Global()
@Module({
  providers: [
    ProjectRoleResolver,
    ProjectAccessResolver,
    OrganizationMembershipService,
  ],
  exports: [
    ProjectRoleResolver,
    ProjectAccessResolver,
    OrganizationMembershipService,
  ],
})
export class AuthorizationModule {}
