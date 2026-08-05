import type { Readable } from 'node:stream';

export const OBJECT_STORAGE = Symbol('OBJECT_STORAGE');

export interface PutResult {
  key: string;
  bytes: number;
}

// Binary artifact store for generated files (currently AI planner drawings).
// Deliberately minimal: no stat(), because put() already reports the byte count
// that callers persist and reuse for Content-Length — one fewer round trip, and
// exactly what an object store would hand back anyway.
export interface ObjectStorage {
  // Writes bytes at `key`, creating parent directories. Overwrites.
  put(key: string, data: Buffer): Promise<PutResult>;
  // Opens `key` for reading. Throws NotFoundException when absent.
  openRead(key: string): Promise<Readable>;
  // Best-effort delete; resolves even when the key is already gone.
  remove(key: string): Promise<void>;
}
