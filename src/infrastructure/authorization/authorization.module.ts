import { Global, Module } from '@nestjs/common';
import { ProjectRoleResolver } from './project-role-resolver.service';

@Global()
@Module({
  providers: [ProjectRoleResolver],
  exports: [ProjectRoleResolver],
})
export class AuthorizationModule {}
