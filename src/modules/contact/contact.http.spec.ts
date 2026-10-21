import {
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Server } from 'node:http';
import request from 'supertest';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator';
import { ContactController } from './contact.controller';
import { ContactService } from './contact.service';
import { ContactCrmSyncService } from './contact-crm-sync.service';

describe('contact HTTP boundary with isolated providers', () => {
  let app: INestApplication;
  const create = jest
    .fn()
    .mockResolvedValue({ reference: 'contact_fixture', status: 'received' });
  const findAll = jest.fn().mockResolvedValue([]);
  const history = jest.fn().mockResolvedValue([]);
  const dispatch = jest
    .fn()
    .mockResolvedValue({ status: 'synced', leadId: 'a'.repeat(24) });
  const status = jest.fn().mockReturnValue({ enabled: false });
  const reflector = new Reflector();
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ContactController],
      providers: [
        { provide: ContactService, useValue: { create, findAll, history } },
        { provide: ContactCrmSyncService, useValue: { dispatch, status } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalGuards(
      {
        canActivate(ctx: ExecutionContext) {
          if (
            reflector.getAllAndOverride(IS_PUBLIC_KEY, [
              ctx.getHandler(),
              ctx.getClass(),
            ])
          )
            return true;
          const req = ctx
            .switchToHttp()
            .getRequest<{ headers: Record<string, string>; user: unknown }>();
          if (!req.headers['x-test-role']) throw new UnauthorizedException();
          req.user = {
            id: 'test-user',
            isPlatformAdmin: req.headers['x-test-role'] === 'platform-admin',
            organizationId: 'own-tenant',
          };
          return true;
        },
      },
      new PlatformAdminGuard(reflector),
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
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => {
    jest.clearAllMocks();
  });
  const body = {
    name: ' Test Person ',
    phone: '9876543210',
    helpType: 'Build a home',
    source: 'hero',
    intent: 'construction',
    consentToContact: true,
    idempotencyKey: 'b1da333c-228a-4f09-b999-39ea6a23d773',
  };
  it('preserves anonymous capture, transforms input and returns a non-personal receipt', async () => {
    const res = await request(app.getHttpServer() as Server)
      .post('/api/v1/contact')
      .send(body)
      .expect(201);
    expect(res.body).toEqual({
      reference: 'contact_fixture',
      status: 'received',
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Test Person',
        intent: 'construction',
        consentToContact: true,
      }),
    );
  });
  it.each([
    'organizationId',
    'organization_id',
    'ownerUserId',
    'assignedTo',
    'stage',
    'crm_delivery',
  ])('rejects caller-controlled %s', async (key) => {
    await request(app.getHttpServer() as Server)
      .post('/api/v1/contact')
      .send({ ...body, [key]: 'foreign' })
      .expect(400);
    expect(create).not.toHaveBeenCalled();
  });
  it('rejects malformed capture before service code', async () => {
    await request(app.getHttpServer() as Server)
      .post('/api/v1/contact')
      .send({
        ...body,
        name: '  ',
        source: 'foreign',
        consentToContact: 'true',
      })
      .expect(400);
    expect(create).not.toHaveBeenCalled();
  });
  it.each([
    '/contact',
    '/contact/crm-status',
    '/contact/foreign/history',
    '/contact/foreign/crm-sync',
  ])('protects %s from anonymous and tenant-admin requests', async (path) => {
    const http = request(app.getHttpServer() as Server);
    const method = path.endsWith('crm-sync') ? 'post' : 'get';
    await http[method](`/api/v1${path}`).expect(401);
    await http[method](`/api/v1${path}`)
      .set('x-test-role', 'tenant-admin')
      .expect(403);
    expect(findAll).not.toHaveBeenCalled();
    expect(history).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('allows only the platform-admin queue and explicit handoff', async () => {
    const http = request(app.getHttpServer() as Server);
    await http
      .get('/api/v1/contact')
      .set('x-test-role', 'platform-admin')
      .expect(200);
    await http
      .post('/api/v1/contact/contact_fixture/crm-sync')
      .set('x-test-role', 'platform-admin')
      .expect(201);
    expect(dispatch).toHaveBeenCalledWith(
      'contact_fixture',
      expect.objectContaining({ id: 'test-user', isPlatformAdmin: true }),
    );
  });
});
