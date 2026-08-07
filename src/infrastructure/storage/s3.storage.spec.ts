import { Readable } from 'node:stream';
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { S3Client } from '@aws-sdk/client-s3';
import { S3Storage } from './s3.storage';

jest.mock('@aws-sdk/client-s3');

async function drain(stream: Readable): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) {
    chunks.push(
      chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)),
    );
  }
  stream.destroy();
  return Buffer.concat(chunks);
}

function makeStorage(bucket = 'grihabandhu-staging-storage'): {
  storage: S3Storage;
  send: jest.Mock;
} {
  const config = {
    getOrThrow: (key: string) =>
      key === 'storage.s3Bucket' ? bucket : 'ap-south-2',
  } as unknown as ConfigService;

  const storage = new S3Storage(config);
  const mockedClient = S3Client as jest.MockedClass<typeof S3Client>;
  // jest.fn() doesn't use `this`, so detaching it from the mock instance below is safe.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const send = mockedClient.mock.instances.at(-1)!.send as jest.Mock;
  return { storage, send };
}

describe('S3Storage', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('round-trips bytes and reports the byte count', async () => {
    const { storage, send } = makeStorage();
    const data = Buffer.from('floor plan pixels');

    send.mockResolvedValueOnce({});
    const put = await storage.put('planner/proj_1/sess_1/img.png', data);
    expect(put).toEqual({
      key: 'planner/proj_1/sess_1/img.png',
      bytes: data.byteLength,
    });

    send.mockResolvedValueOnce({ Body: Readable.from([data]) });
    const read = await drain(
      await storage.openRead('planner/proj_1/sess_1/img.png'),
    );
    expect(read.equals(data)).toBe(true);
  });

  it('throws NotFoundException when the object does not exist', async () => {
    const { storage, send } = makeStorage();
    const error = new Error('not found');
    error.name = 'NoSuchKey';
    send.mockRejectedValueOnce(error);

    await expect(storage.openRead('planner/nope.png')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('propagates errors other than NoSuchKey', async () => {
    const { storage, send } = makeStorage();
    const error = new Error('access denied');
    error.name = 'AccessDenied';
    send.mockRejectedValueOnce(error);

    await expect(storage.openRead('planner/x.png')).rejects.toThrow(
      'access denied',
    );
  });

  it('removes a key, resolving even if the SDK reports it already gone', async () => {
    const { storage, send } = makeStorage();
    send.mockResolvedValueOnce({});

    await expect(storage.remove('a/b.png')).resolves.toBeUndefined();
  });

  it('logs instead of throwing when the bucket is not reachable at boot', async () => {
    const { storage, send } = makeStorage();
    send.mockRejectedValueOnce(new Error('timeout'));

    await expect(storage.onModuleInit()).resolves.toBeUndefined();
  });
});
