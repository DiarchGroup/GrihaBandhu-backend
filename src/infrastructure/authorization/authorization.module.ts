import { Global, Module } from '@nestjs/common';
import { ProjectAccessResolver } from './project-access-resolver.service';
import { ProjectRoleResolver } from './project-role-resolver.service';

@Global()
@Module({
  providers: [ProjectRoleResolver, ProjectAccessResolver],
  exports: [ProjectRoleResolver, ProjectAccessResolver],
})
export class AuthorizationModule {}
