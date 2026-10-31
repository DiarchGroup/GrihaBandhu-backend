import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter';
import { currentRequestId, requestContext } from './request-context';
import { privacySafeSignal } from './diagnostics';
import { requestDiagnostics } from './request-diagnostics.middleware';
@Controller('fixture')
class DiagnosticFixture {
  @Get(':id') async run() {
    await Promise.resolve();
    return { correlated: !!currentRequestId() };
  }
  @Get() error() {
    throw new ServiceUnavailableException('Fixture unavailable');
  }
}
describe('privacy-safe request diagnostics', () => {
  it('retains only supported fields and server correlation', () => {
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    requestContext.run({ requestId: 'server-test-id' }, () =>
      privacySafeSignal('planner_job_completed', {
        status: 'SUCCEEDED',
        count: 1,
        secret: 'private-token',
        userId: 'private-person',
        durationMs: Infinity,
      }),
    );
    expect(log).toHaveBeenCalledWith(
      JSON.stringify({
        event: 'planner_job_completed',
        status: 'SUCCEEDED',
        count: 1,
        requestId: 'server-test-id',
      }),
    );
    log.mockRestore();
  });
  it('correlates successful/failed requests without IDs, query tokens, headers or raw exceptions', async () => {
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const module = await Test.createTestingModule({
      controllers: [DiagnosticFixture],
    }).compile();
    const app = module.createNestApplication({ logger: false });
    app.use(requestDiagnostics);
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    try {
      const response = await request(app.getHttpServer() as Server)
        .get('/fixture/private-person?token=private-token')
        .set('X-Request-ID', 'caller-controlled')
        .expect(200);
      expect(response.headers['x-request-id']).toMatch(/^[a-f0-9-]{36}$/);
      expect(response.body).toEqual({ correlated: true });
      await request(app.getHttpServer() as Server)
        .get('/fixture?token=private-token')
        .expect(503);
      const raw = JSON.stringify(log.mock.calls);
      expect(raw).toContain('/fixture/:id');
      expect(raw).toContain('http_server_error');
      expect(raw).not.toMatch(
        /private-person|private-token|caller-controlled|Fixture unavailable/,
      );
    } finally {
      await app.close();
      log.mockRestore();
    }
  });
});
