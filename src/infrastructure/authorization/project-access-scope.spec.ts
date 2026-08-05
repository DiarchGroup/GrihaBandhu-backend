import { ForbiddenException } from '@nestjs/common';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { Role } from '../../common/enums/role.enum';
import { resolveProjectAccessScope } from './project-access-scope';

function user(
  overrides: Partial<AuthenticatedUser> = {},
): AuthenticatedUser {
  return {
    id: 'user_1',
    email: 'u@example.com',
    roles: [Role.USER],
    orgRoles: [],
    orgPermissions: [],
    isPlatformAdmin: false,
    ...overrides,
  };
}

describe('resolveProjectAccessScope', () => {
  it('gives platform admins ALL', () => {
    expect(
      resolveProjectAccessScope(user({ isPlatformAdmin: true })),
    ).toEqual({ type: 'ALL' });
  });

  it('scopes org members to their organization and carries userId', () => {
    expect(
      resolveProjectAccessScope(
        user({ organizationId: 'org_1', id: 'user_9' }),
      ),
    ).toEqual({
      type: 'ORGANIZATION',
      organizationId: 'org_1',
      userId: 'user_9',
    });
  });

  // Project members who logged in without a WorkOS org (demo, personal login)
  // still need generate/chat to work — they already pass project:view on the BFF.
  it('falls back to MEMBER when the session has no organization', () => {
    expect(resolveProjectAccessScope(user({ id: 'user_2' }))).toEqual({
      type: 'MEMBER',
      userId: 'user_2',
    });
  });

  it('rejects a completely missing caller', () => {
    expect(() => resolveProjectAccessScope(undefined)).toThrow(
      ForbiddenException,
    );
  });
});
