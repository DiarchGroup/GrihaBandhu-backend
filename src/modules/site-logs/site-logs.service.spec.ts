import { BadRequestException, NotFoundException } from '@nestjs/common';
import { todayIst } from './site-log-date';
import { SiteLogsService } from './site-logs.service';

const JPEG = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(16)]);
const SCOPE = { type: 'ALL' } as never;

function build() {
  const prisma = {
    site_logs: {
      create: jest.fn((args: { data: Record<string, unknown> }) =>
        Promise.resolve({ ...args.data, created_at: new Date() }),
      ),
      findFirst: jest.fn(() => Promise.resolve(null as { id: string } | null)),
    },
  };
  const storage = {
    put: jest.fn((key: string, data: Buffer) =>
      Promise.resolve({ key, bytes: data.length }),
    ),
    openRead: jest.fn(() => Promise.resolve('stream')),
    remove: jest.fn(() => Promise.resolve()),
  };
  const resolver = {
    getAccessibleProject: jest.fn(() =>
      Promise.resolve({ id: 'p1', organization_id: 'org_1' }),
    ),
  };
  const audit = { record: jest.fn(() => Promise.resolve()) };
  const service = new SiteLogsService(
    prisma as never,
    resolver as never,
    audit as never,
    storage as never,
  );
  return { service, prisma, storage, resolver, audit };
}

describe('SiteLogsService.create', () => {
  it('stores photos under the project and records their keys', async () => {
    const { service, storage, audit } = build();

    const log = await service.create(
      'p1',
      SCOPE,
      { summary: ' Slab cast ', labourCount: 12 },
      [{ buffer: JPEG, size: JPEG.length }],
      'user_1',
    );

    expect(log.summary).toBe('Slab cast');
    expect(log.logDate).toBe(todayIst());
    expect(log.photoKeys).toHaveLength(1);
    expect(log.photoKeys[0]).toMatch(/^[0-9a-f-]{36}\.jpg$/);
    expect(storage.put).toHaveBeenCalledWith(
      `site-logs/p1/${log.photoKeys[0]}`,
      JPEG,
    );
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('rejects a non-image whatever the client called it, storing nothing', async () => {
    const { service, storage, prisma } = build();
    const html = Buffer.from('<html><script>alert(1)</script></html>');

    await expect(
      service.create(
        'p1',
        SCOPE,
        { summary: 'x' },
        [
          { buffer: JPEG, size: JPEG.length },
          { buffer: html, size: html.length },
        ],
        'user_1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(storage.put).not.toHaveBeenCalled();
    expect(prisma.site_logs.create).not.toHaveBeenCalled();
  });

  it('removes stored photos when the insert fails', async () => {
    const { service, storage, prisma } = build();
    prisma.site_logs.create.mockRejectedValueOnce(new Error('db down'));

    await expect(
      service.create(
        'p1',
        SCOPE,
        { summary: 'x' },
        [{ buffer: JPEG, size: JPEG.length }],
        'user_1',
      ),
    ).rejects.toThrow('db down');

    expect(storage.remove).toHaveBeenCalledTimes(1);
  });

  it('rejects a future logDate', async () => {
    const { service } = build();
    await expect(
      service.create(
        'p1',
        SCOPE,
        { summary: 'x', logDate: '2999-01-01' },
        [],
        'u',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('SiteLogsService.openPhoto', () => {
  const KEY = '123e4567-e89b-12d3-a456-426614174000.jpg';

  it('404s a key that no log of this project owns, without touching storage', async () => {
    const { service, storage, prisma } = build();

    await expect(service.openPhoto('p1', KEY, SCOPE)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.site_logs.findFirst).toHaveBeenCalledWith({
      where: { project_id: 'p1', photo_keys: { has: KEY } },
      select: { id: true },
    });
    expect(storage.openRead).not.toHaveBeenCalled();
  });

  it('404s path-shaped keys before any lookup', async () => {
    const { service, resolver } = build();

    await expect(
      service.openPhoto('p1', '../p2/' + KEY, SCOPE),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(resolver.getAccessibleProject).not.toHaveBeenCalled();
  });

  it('serves an owned photo with the type implied by its key', async () => {
    const { service, storage, prisma } = build();
    prisma.site_logs.findFirst.mockResolvedValueOnce({ id: 'sitelog_1' });

    const file = await service.openPhoto('p1', KEY, SCOPE);

    expect(file.contentType).toBe('image/jpeg');
    expect(storage.openRead).toHaveBeenCalledWith(`site-logs/p1/${KEY}`);
  });
});
