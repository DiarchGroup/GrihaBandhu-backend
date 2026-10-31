import { Logger } from '@nestjs/common';
import { Readable } from 'node:stream';
import { ObservedStorage } from './observed-storage';
describe('storage diagnostic boundary', () => {
  it('preserves operation outcomes while logging no key, path or raw error', async () => {
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const fail = () =>
      Promise.reject(new Error('private access token and bucket'));
    const storage = new ObservedStorage(
      { put: fail, openRead: fail, remove: fail },
      's3',
    );
    await expect(
      storage.put('private/customer/file', Buffer.from('x')),
    ).rejects.toThrow('private access');
    await expect(storage.openRead('private/customer/file')).rejects.toThrow(
      'private access',
    );
    const messages = JSON.stringify(log.mock.calls);
    expect(messages).toContain('storage_operation_failed');
    expect(messages).not.toMatch(/private|bucket|token/);
    log.mockRestore();
  });
  it('forwards startup and observes asynchronous stream errors', async () => {
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const init = jest.fn().mockResolvedValue(undefined);
    const stream = new Readable({ read() {} });
    const storage = new ObservedStorage(
      {
        onModuleInit: init,
        put: () => Promise.resolve({ key: 'k', bytes: 1 }),
        openRead: () => Promise.resolve(stream),
        remove: () => Promise.resolve(),
      },
      'local',
    );
    await storage.onModuleInit();
    await storage.openRead('private/path');
    stream.emit('error', new Error('private/path'));
    expect(init).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).toContain('storage_stream_failed');
    log.mockRestore();
    stream.destroy();
  });
});
