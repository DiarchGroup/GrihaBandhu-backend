import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PLATFORM_ADMIN_KEY } from '../../common/decorators/platform-admin.decorator';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';

describe('ContactController', () => {
  let guard: PlatformAdminGuard;
  const reflector = new Reflector();

  beforeEach(() => {
    guard = new PlatformAdminGuard(reflector);
  });

  function createExecutionContext(isPlatformAdmin: boolean): ExecutionContext {
    const handler = () => undefined;

    Reflect.defineMetadata(PLATFORM_ADMIN_KEY, true, handler);

    return {
      getHandler: () => handler,
      getClass: () => class TestController {},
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

      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);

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
