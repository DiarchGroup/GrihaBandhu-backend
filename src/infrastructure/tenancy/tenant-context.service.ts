import { ForbiddenException, Inject, Injectable, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import type { Request } from 'express';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';

@Injectable({ scope: Scope.REQUEST })
export class TenantContextService {
  constructor(@Inject(REQUEST) private readonly request: Request) {}

  get organizationId(): string | undefined {
    const user = this.request['user'] as AuthenticatedUser | undefined;
    return user?.organizationId;
  }

  getOrganizationIdOrThrow(): string {
    const organizationId = this.organizationId;
    if (!organizationId) {
      throw new ForbiddenException('No organization context on this request');
    }
    return organizationId;
  }
}
