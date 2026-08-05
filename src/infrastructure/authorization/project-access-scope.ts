import { ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';

// How a caller may reach a project:
//   ALL          — platform admin; any project id
//   ORGANIZATION — session carries an org (and usually a userId so assigned
//                  projects outside that org still resolve — multi-org members)
//   MEMBER       — no org on the WorkOS session; only projects with an active
//                  user_project_roles row for this user
//
// MEMBER exists because /projects/mine is deliberately membership-scoped and
// works before a caller has an organization (demo onboarding, personal login).
// Requiring organizationId there would 403 generate/chat for anyone who can
// already open the project UI via project:view.
export type ProjectAccessScope =
  | { type: 'ALL' }
  | { type: 'ORGANIZATION'; organizationId: string; userId?: string }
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
      ...(currentUser.id ? { userId: currentUser.id } : {}),
    };
  }

  if (currentUser?.id) {
    return { type: 'MEMBER', userId: currentUser.id };
  }

  throw new ForbiddenException('No organization context on this request');
}
