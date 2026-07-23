import { PERMISSIONS } from '../../common/constants/permissions';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';

export function isPlatformAdmin(user: AuthenticatedUser): boolean {
  return user.isPlatformAdmin;
}

export function isOrganizationAdmin(
  user: AuthenticatedUser,
  projectOrganizationId: string | null | undefined,
): boolean {
  return (
    user.orgPermissions.includes(PERMISSIONS.PROJECT_CREATE) &&
    !!projectOrganizationId &&
    projectOrganizationId === user.organizationId
  );
}
