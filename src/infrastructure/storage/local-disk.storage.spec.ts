import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LocalDiskStorage } from './local-disk.storage';

async function drain(stream: Readable): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) {
    chunks.push(
      chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)),
    );
  }
  // Fully-consumed file streams can still keep Jest open until destroyed.
  stream.destroy();
  return Buffer.concat(chunks);
}

function makeStorage(root: string, nodeEnv = 'test'): LocalDiskStorage {
  return new LocalDiskStorage({
    getOrThrow: () => root,
    get: () => nodeEnv,
  } as unknown as ConfigService);
}

describe('LocalDiskStorage', () => {
  let root: string;
  let storage: LocalDiskStorage;

  beforeEach(async () => {
    root = await fsp.mkdtemp(path.join(tmpdir(), 'grb-storage-'));
    storage = makeStorage(root);
    await storage.onModuleInit();
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('round-trips bytes and reports the byte count', async () => {
    const data = Buffer.from('floor plan pixels');

    const put = await storage.put('planner/proj_1/sess_1/img.png', data);
    expect(put).toEqual({
      key: 'planner/proj_1/sess_1/img.png',
      bytes: data.byteLength,
    });

    const read = await drain(
      await storage.openRead('planner/proj_1/sess_1/img.png'),
    );
    expect(read.equals(data)).toBe(true);
  });

  it('creates nested directories and leaves no temp file behind', async () => {
    await storage.put('planner/proj_1/sess_1/img.png', Buffer.from('x'));

    const entries = await fsp.readdir(path.join(root, 'planner/proj_1/sess_1'));
    expect(entries).toEqual(['img.png']);
    expect(entries.some((name) => name.includes('.tmp-'))).toBe(false);
  });

  it('overwrites an existing key', async () => {
    await storage.put('a/b.png', Buffer.from('first'));
    await storage.put('a/b.png', Buffer.from('second'));

    const read = await drain(await storage.openRead('a/b.png'));
    expect(read.toString()).toBe('second');
  });

  it('throws NotFoundException for a missing key', async () => {
    await expect(storage.openRead('planner/nope.png')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('removes a key and tolerates removing it twice', async () => {
    await storage.put('a/b.png', Buffer.from('x'));

    await storage.remove('a/b.png');
    await expect(storage.remove('a/b.png')).resolves.toBeUndefined();
    await expect(storage.openRead('a/b.png')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  // Keys are application-built rather than request-supplied, so this is defence
  // in depth — but a future caller must not be able to escape the root.
  it.each([
    '../etc/passwd',
    'a/../../b',
    '/etc/passwd',
    './a',
    '',
    'a/../..',
    'a//../../../b',
  ])('rejects the traversal-unsafe key %p', async (key) => {
    await expect(storage.put(key, Buffer.from('x'))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(storage.openRead(key)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(storage.remove(key)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('does not read a file that a rejected key would have resolved to', async () => {
    const outside = path.join(root, '..', `grb-outside-${randomUUID()}`);
    await fsp.writeFile(outside, 'secret');
    try {
      await expect(
        storage.openRead(`../${path.basename(outside)}`),
      ).rejects.toBeInstanceOf(BadRequestException);
    } finally {
      await fsp.rm(outside, { force: true });
    }
  });

  // Must not throw: the app has to boot even when the data directory is
  // unusable, so the failure surfaces later as a 503 on generate instead.
  // Point the root at a regular file so mkdir fails with ENOTDIR immediately
  // (using /proc paths can hang on Linux CI).
  it('logs instead of throwing when the root is not writable', async () => {
    const fileAsRoot = path.join(root, 'not-a-directory');
    await fsp.writeFile(fileAsRoot, 'x');

    const unwritable = makeStorage(fileAsRoot);

    await expect(unwritable.onModuleInit()).resolves.toBeUndefined();
  });

  // A checkout-relative root is the durable store today, so it silently loses
  // every drawing on the next re-provision. Boot has to say so out loud.
  it('reports a production storage root inside the working directory', async () => {
    const inside = path.join(process.cwd(), 'var', 'storage');
    const logged: string[] = [];
    const storageInCwd = makeStorage(inside, 'production');
    jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation((message) => logged.push(String(message)));

    await storageInCwd.onModuleInit();

    expect(logged.join('\n')).toContain('checkout_relative_root');
    expect(logged.join('\n')).not.toContain(inside);
    jest.restoreAllMocks();
  });

  it('stays quiet for a production root outside the working directory', async () => {
    const logged: string[] = [];
    const storageOutside = makeStorage(root, 'production');
    jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation((message) => logged.push(String(message)));

    await storageOutside.onModuleInit();

    expect(logged).toEqual([]);
    jest.restoreAllMocks();
  });
});
