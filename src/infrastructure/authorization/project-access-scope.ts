import { ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';

export type ProjectAccessScope =
  | { type: 'ALL' }
  | { type: 'ORGANIZATION'; organizationId: string }
  | { type: 'MEMBER'; userId: string };

export function resolveProjectAccessScope(
  currentUser?: AuthenticatedUser,
): ProjectAccessScope {
  if (currentUser?.isPlatformAdmin) {
    return { type: 'ALL' };
  }

  if (currentUser?.organizationId) {
    return {
      type: 'ORGANIZATION',
      organizationId: currentUser.organizationId,
    };
  }

  if (currentUser?.id) {
    return { type: 'MEMBER', userId: currentUser.id };
  }

  throw new ForbiddenException('No organization context on this request');
}
