import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { requireOrganizationId } from '../../common/utils/require-organization-id';

export type ProjectAccessScope =
  | { type: 'ALL' }
  | { type: 'ORGANIZATION'; organizationId: string };

export function resolveProjectAccessScope(
  currentUser?: AuthenticatedUser,
): ProjectAccessScope {
  if (currentUser?.isPlatformAdmin) {
    return { type: 'ALL' };
  }
  return {
    type: 'ORGANIZATION',
    organizationId: requireOrganizationId(currentUser),
  };
}
