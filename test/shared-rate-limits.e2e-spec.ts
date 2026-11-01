import { createHash, randomUUID } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import { createWorkflowsFixture } from './fixtures/workflows';
import { PostgresThrottlerStorage } from '../src/infrastructure/rate-limit/postgres-throttler.storage';
const url = process.env.WORKFLOW_FIXTURE_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite('shared PostgreSQL request limits', () => {
  let fixture: Awaited<ReturnType<typeof createWorkflowsFixture>>;
  beforeAll(async () => {
    fixture = await createWorkflowsFixture(url!);
  });
  afterAll(async () => {
    await fixture.close();
  });
  it('counts concurrent instances atomically, isolates buckets and resumes only after expiry', async () => {
    const a = new PostgresThrottlerStorage(fixture.prisma);
    const b = new PostgresThrottlerStorage(fixture.prisma);
    const key = randomUUID();
    const counts = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        (i % 2 ? a : b).increment(key, 60000, 5, 60000, 'fixture'),
      ),
    );
    expect(counts.filter((row) => !row.isBlocked)).toHaveLength(5);
    expect(counts.filter((row) => row.isBlocked)).toHaveLength(7);
    expect(
      (await a.increment(key, 60000, 5, 60000, 'other-policy')).totalHits,
    ).toBe(1);
    const digest = createHash('sha256')
      .update(JSON.stringify(['fixture', key]))
      .digest('hex');
    const row = await fixture.prisma.request_rate_limits.findUniqueOrThrow({
      where: { key_hash: digest },
    });
    expect(row.key_hash).not.toContain(key);
    // Expiring the counting window alone cannot bypass an active block.
    await fixture.prisma.request_rate_limits.update({
      where: { key_hash: digest },
      data: { expires_at: new Date(0) },
    });
    expect((await b.increment(key, 60000, 5, 60000, 'fixture')).isBlocked).toBe(
      true,
    );
    await fixture.prisma.request_rate_limits.update({
      where: { key_hash: digest },
      data: { blocked_until: new Date(0) },
    });
    expect(await a.increment(key, 60000, 5, 60000, 'fixture')).toMatchObject({
      totalHits: 1,
      isBlocked: false,
      timeToExpire: 60,
    });
    await fixture.prisma.request_rate_limits.deleteMany({
      where: {
        key_hash: {
          in: [
            digest,
            createHash('sha256')
              .update(JSON.stringify(['other-policy', key]))
              .digest('hex'),
          ],
        },
      },
    });
  });
  it('fails closed with a generic unavailable error when the shared counter cannot be read', async () => {
    const storage = new PostgresThrottlerStorage(fixture.prisma);
    const query = jest
      .spyOn(fixture.prisma, '$queryRaw')
      .mockRejectedValueOnce(new Error('private database error'));
    await expect(
      storage.increment('fixture', 1000, 1, 1000, 'test'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    query.mockRestore();
  });
});
