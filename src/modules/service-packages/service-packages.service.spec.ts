import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { ServicePackagesService } from './service-packages.service';
import type { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { AuditLogService } from '../../infrastructure/audit/audit-log.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
const user = { id: 'operator', isPlatformAdmin: true } as AuthenticatedUser;
function setup() {
  const row = {
    id: 'package',
    group_id: 'group',
    version: 1,
    status: 'PUBLISHED',
    request_key: 'private-key',
    input_hash: 'private-hash',
    title: 'Fixture scope',
    description: 'Fixture description',
    scope_text: 'Included scope',
    exclusions_text: 'Exclusions',
    terms_text: 'Approved fixture terms',
    price_inr: null,
    revision: 2,
    approval_note: 'private approval evidence',
    published_by: 'operator',
    published_at: new Date(),
    created_by: 'operator',
    created_at: new Date(),
    updated_at: new Date(),
  };
  const findMany = jest.fn().mockResolvedValue([row]);
  const client = {
    service_package_versions: {
      findMany,
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(row),
      findUniqueOrThrow: jest.fn().mockResolvedValue(row),
      update: jest.fn(),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  const prisma = {
    ...client,
    $transaction: jest.fn((run: (tx: typeof client) => Promise<unknown>) =>
      run(client),
    ),
  };
  const service = new ServicePackagesService(
    prisma as unknown as PrismaService,
    { record: jest.fn() } as unknown as AuditLogService,
  );
  return { service, row, client, prisma, findMany };
}
describe('commercial package publication boundary', () => {
  it('exposes only public content and requires a published-state filter', async () => {
    const { service, findMany } = setup();
    const page = await service.published();
    expect(page.items).toHaveLength(1);
    expect(findMany).toHaveBeenCalledWith({
      where: { status: 'PUBLISHED' },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: 21,
    });
    const raw = JSON.stringify(page);
    for (const privateField of [
      'approvalNote',
      'publishedBy',
      'createdBy',
      'input_hash',
      'request_key',
      'private approval evidence',
    ])
      expect(raw).not.toContain(privateField);
  });
  it('denies non-platform operators before persistence', () => {
    const { service, prisma } = setup();
    expect(() => service.drafts({ ...user, isPlatformAdmin: false })).toThrow(
      ForbiddenException,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('requires an explicit meaningful operator approval before publication', async () => {
    const { service, prisma } = setup();
    await expect(
      service.publish('package', user, {
        expectedRevision: 0,
        approvedForPublication: false as true,
        approvalNote: 'Not a valid confirmation',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('cannot edit a published record even with operator authority', async () => {
    const { service, client } = setup();
    await expect(
      service.edit('package', user, {
        expectedRevision: 2,
        title: 'Changed title',
        description: 'Changed description',
        scopeText: 'Changed scope',
        exclusionsText: '',
        termsText: 'Changed terms sufficiently long',
        priceInr: null,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(client.service_package_versions.update).not.toHaveBeenCalled();
  });
});
