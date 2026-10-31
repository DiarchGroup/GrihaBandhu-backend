import type { Readable } from 'node:stream';
import { privacySafeSignal } from '../diagnostics/diagnostics';
import type { ObjectStorage, PutResult } from './object-storage.interface';
type ManagedStorage = ObjectStorage & { onModuleInit?: () => Promise<void> };
export class ObservedStorage implements ObjectStorage {
  constructor(
    private readonly target: ManagedStorage,
    private readonly driver: 'local' | 's3',
  ) {}
  async onModuleInit(): Promise<void> {
    await this.target.onModuleInit?.();
  }
  private async operation<T>(
    operation: 'put' | 'open_read' | 'remove',
    run: () => Promise<T>,
  ): Promise<T> {
    try {
      return await run();
    } catch (error) {
      privacySafeSignal('storage_operation_failed', {
        operation,
        driver: this.driver,
      });
      throw error;
    }
  }
  put(key: string, data: Buffer): Promise<PutResult> {
    return this.operation('put', () => this.target.put(key, data));
  }
  async openRead(key: string): Promise<Readable> {
    const stream = await this.operation('open_read', () =>
      this.target.openRead(key),
    );
    stream.once('error', () =>
      privacySafeSignal('storage_stream_failed', {
        operation: 'open_read',
        driver: this.driver,
      }),
    );
    return stream;
  }
  remove(key: string): Promise<void> {
    return this.operation('remove', () => this.target.remove(key));
  }
}
