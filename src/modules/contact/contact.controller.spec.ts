
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ContactController } from './contact.controller';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';

describe('ContactController', () => {
  let guard: PlatformAdminGuard;
  const reflector = new Reflector();

  beforeEach(() => {
    guard = new PlatformAdminGuard(reflector);
  });

  function createExecutionContext(
    isPlatformAdmin: boolean,
  ): ExecutionContext {
    return {
      getHandler: () => ContactController.prototype.findAll,
      getClass: () => ContactController,
      switchToHttp: () => ({
        getRequest: () => ({
          user: { isPlatformAdmin },
        }),
      }),
    } as unknown as ExecutionContext;
  }

  describe('GET contact - platform admin access', () => {
    it('should throw 403 Forbidden for a non-platform-admin', () => {
      const context = createExecutionContext(false);

      expect(() => guard.canActivate(context)).toThrow(
        ForbiddenException,
      );

      expect(() => guard.canActivate(context)).toThrow(
        'Requires platform admin access',
      );
    });

    it('should allow a platform-admin', () => {
      const context = createExecutionContext(true);

      expect(guard.canActivate(context)).toBe(true);
    });
  });
});
