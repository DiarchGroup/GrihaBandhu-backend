import { SetMetadata } from '@nestjs/common';

export const PROJECT_PERMISSIONS_KEY = 'projectPermissions';

export const RequireProjectPermission = (...permissions: string[]) =>
  SetMetadata(PROJECT_PERMISSIONS_KEY, permissions);
