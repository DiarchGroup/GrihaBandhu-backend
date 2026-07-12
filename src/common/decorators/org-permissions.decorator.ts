import { SetMetadata } from '@nestjs/common';

export const ORG_PERMISSIONS_KEY = 'orgPermissions';

export const RequireOrgPermission = (...permissions: string[]) =>
  SetMetadata(ORG_PERMISSIONS_KEY, permissions);
