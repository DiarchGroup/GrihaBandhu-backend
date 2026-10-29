import {
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Server } from 'node:http';
import { ProjectRbacGuard } from '../../common/guards/project-rbac.guard';
import { EffectiveAccessResolver } from '../../infrastructure/authorization/effective-access-resolver.service';
import { ProjectAccessResolver } from '../../infrastructure/authorization/project-access-resolver.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { MilestonesController } from './milestones.controller';
import { MilestonesService } from './milestones.service';

describe('milestone HTTP contract (isolated providers)', () => {
  let app: INestApplication;
  const create = jest.fn().mockResolvedValue({ id: 'm1', project_id: 'own' });
  const payload = {
    title: 'Foundation',
    date_label: 'October',
    status: 'Active',
    sort_order: 0,
  };

  beforeAll(async () => {
    const prisma = {
      $transaction: jest.fn((callback: (tx: unknown) => Promise<unknown>) =>
        callback(prisma),
      ),
      $queryRaw: jest.fn().mockResolvedValue([]),
      projects: {
        findFirst: jest.fn(({ where }: { where: { id: string } }) =>
          where.id === 'own' ? { id: 'own', organization_id: 'org1' } : null,
        ),
      },
      milestones: {
        create,
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;
    const module = await Test.createTestingModule({
      controllers: [MilestonesController],
      providers: [
        {
          provide: MilestonesService,
          useValue: new MilestonesService(
            prisma,
            new ProjectAccessResolver(prisma),
            { record: jest.fn() } as never,
          ),
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalGuards(
      {
        canActivate: (ctx: ExecutionContext) => {
          const req = ctx
            .switchToHttp()
            .getRequest<{ headers: Record<string, string>; user: unknown }>();
          if (!req.headers['x-test-permission'])
            throw new UnauthorizedException();
          req.user = {
            id: 'user1',
            organizationId: 'org1',
            isPlatformAdmin: false,
          };
          return true;
        },
      },
      new ProjectRbacGuard(new Reflector(), {
        hasProjectPermission: (
          _user: unknown,
          _project: string,
          required: string[],
        ) => Promise.resolve(required.includes(currentPermission)),
      } as unknown as EffectiveAccessResolver),
    );
    app.use(
      (
        req: { headers: Record<string, string> },
        _res: unknown,
        next: () => void,
      ) => {
        currentPermission = req.headers['x-test-permission'];
        next();
      },
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });
  let currentPermission: string;
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => {
    create.mockClear();
  });

  it('accepts the BFF payload without project_id on the nested route', async () => {
    await request(app.getHttpServer() as Server)
      .post('/api/v1/projects/own/milestones')
      .set('x-test-permission', 'milestone:edit')
      .send(payload)
      .expect(201);
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        project_id: 'own',
        ...payload,
      }) as unknown,
    });
  });
  it('rejects the old DTO project_id field', async () => {
    await request(app.getHttpServer() as Server)
      .post('/api/v1/projects/own/milestones')
      .set('x-test-permission', 'milestone:edit')
      .send({ ...payload, project_id: 'foreign' })
      .expect(400);
    expect(create).not.toHaveBeenCalled();
  });
  it('requires authentication and milestone:edit rather than project:edit', async () => {
    await request(app.getHttpServer() as Server)
      .post('/api/v1/projects/own/milestones')
      .send(payload)
      .expect(401);
    await request(app.getHttpServer() as Server)
      .post('/api/v1/projects/own/milestones')
      .set('x-test-permission', 'project:edit')
      .send(payload)
      .expect(403);
    expect(create).not.toHaveBeenCalled();
  });
  it('rejects a foreign project even when the permission guard permits the role', async () => {
    await request(app.getHttpServer() as Server)
      .post('/api/v1/projects/foreign/milestones')
      .set('x-test-permission', 'milestone:edit')
      .send(payload)
      .expect(404);
    expect(create).not.toHaveBeenCalled();
  });
  it('does not expose a milestone from another project', async () => {
    await request(app.getHttpServer() as Server)
      .get('/api/v1/projects/own/milestones/foreign-milestone')
      .set('x-test-permission', 'project:view')
      .expect(404);
  });
});
