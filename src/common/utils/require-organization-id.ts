import { ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser } from '../interfaces/authenticated-user.interface';

export function requireOrganizationId(currentUser?: AuthenticatedUser): string {
  if (!currentUser?.organizationId) {
    throw new ForbiddenException('No organization context on this request');
  }
  return currentUser.organizationId;
}
