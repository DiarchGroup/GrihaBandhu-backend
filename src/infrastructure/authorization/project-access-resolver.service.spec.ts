import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectAccessResolver } from './project-access-resolver.service';

function prismaWith(
  findUnique: jest.Mock,
  findFirst: jest.Mock,
): PrismaService {
  return {
    projects: { findUnique, findFirst },
  } as unknown as PrismaService;
}

describe('ProjectAccessResolver.getAccessibleProject', () => {
  const project = {
    id: 'proj_1',
    organization_id: 'org_1',
    project_name: 'Villa',
  };

  it('loads any project for ALL scope', async () => {
    const findUnique = jest.fn().mockResolvedValue(project);
    const findFirst = jest.fn();
    const resolver = new ProjectAccessResolver(
      prismaWith(findUnique, findFirst),
    );

    await expect(
      resolver.getAccessibleProject('proj_1', { type: 'ALL' }),
    ).resolves.toBe(project);
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 'proj_1' } });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('matches org id or membership for ORGANIZATION scope', async () => {
    const findUnique = jest.fn();
    const findFirst = jest.fn().mockResolvedValue(project);
    const resolver = new ProjectAccessResolver(
      prismaWith(findUnique, findFirst),
    );

    await resolver.getAccessibleProject('proj_1', {
      type: 'ORGANIZATION',
      organizationId: 'org_1',
      userId: 'user_1',
    });

    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: 'proj_1',
        OR: [
          { organization_id: 'org_1' },
          {
            user_project_roles: {
              some: { user_id: 'user_1', revoked_at: null },
            },
          },
        ],
      },
    });
  });

  it('matches membership only for MEMBER scope', async () => {
    const findUnique = jest.fn();
    const findFirst = jest.fn().mockResolvedValue(project);
    const resolver = new ProjectAccessResolver(
      prismaWith(findUnique, findFirst),
    );

    await resolver.getAccessibleProject('proj_1', {
      type: 'MEMBER',
      userId: 'user_1',
    });

    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: 'proj_1',
        OR: [
          {
            user_project_roles: {
              some: { user_id: 'user_1', revoked_at: null },
            },
          },
        ],
      },
    });
  });

  it('404s when nothing matches', async () => {
    const resolver = new ProjectAccessResolver(
      prismaWith(
        jest.fn().mockResolvedValue(null),
        jest.fn().mockResolvedValue(null),
      ),
    );

    await expect(
      resolver.getAccessibleProject('missing', {
        type: 'MEMBER',
        userId: 'user_1',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
