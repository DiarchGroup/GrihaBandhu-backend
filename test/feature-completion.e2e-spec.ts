import type { Server } from 'node:http';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import request from 'supertest';
import { PlatformAdminGuard } from '../src/common/guards/platform-admin.guard';
import { OrganizationRbacGuard } from '../src/common/guards/organization-rbac.guard';
import { OrganizationsController } from '../src/modules/organizations/organizations.controller';
import { OrganizationsService } from '../src/modules/organizations/organizations.service';
import { GstRatesController } from '../src/modules/gst-rates/gst-rates.controller';
import { GstRatesService } from '../src/modules/gst-rates/gst-rates.service';
import { AuditLogService } from '../src/infrastructure/audit/audit-log.service';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { WorkosService } from '../src/infrastructure/workos/workos.service';
import { OrganizationMembershipService } from '../src/infrastructure/authorization/organization-membership.service';
import type { AuthenticatedUser } from '../src/common/interfaces/authenticated-user.interface';
import { Reflector } from '@nestjs/core';

// This suite refuses shared/remote databases. The caller explicitly provisions
// and migrates an ephemeral localhost fixture database; no app .env is loaded.
const fixtureUrl = process.env.FEATURE_FIXTURE_DATABASE_URL;
const fixtureSuite = fixtureUrl ? describe : describe.skip;
fixtureSuite('feature completion HTTP and PostgreSQL acceptance', () => {
  let app: INestApplication<Server>;
  let httpServer: Server;
  let prisma: PrismaService;
  const org1 = 'feature_fixture_org1';
  const org2 = 'feature_fixture_org2';
  const actor = 'feature_fixture_user';
  const code = 'FEATURE-FIXTURE-ONLY';
  beforeAll(async () => {
    const url = new URL(fixtureUrl!);
    if (
      !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.port !== '5439' ||
      url.pathname !== '/grihabandhu_fixture'
    )
      throw new Error(
        'Requires the isolated feature fixture database on localhost:5439',
      );
    const module = await Test.createTestingModule({
      controllers: [OrganizationsController, GstRatesController],
      providers: [
        OrganizationsService,
        GstRatesService,
        PrismaService,
        AuditLogService,
        {
          provide: ConfigService,
          useValue: new ConfigService({ database: { url: fixtureUrl } }),
        },
        { provide: WorkosService, useValue: {} },
        { provide: OrganizationMembershipService, useValue: {} },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<Server>>({
      logger: false,
    });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalGuards(
      {
        canActivate(context: ExecutionContext) {
          const req = context
            .switchToHttp()
            .getRequest<Request & { user: AuthenticatedUser }>();
          const role = req.headers['x-fixture-role'];
          if (!role) throw new UnauthorizedException();
          req.user = {
            id: actor,
            email: 'fixture@example.com',
            roles: [],
            organizationId: org1,
            orgRoles: [String(role)],
            orgPermissions: role === 'admin' ? ['project:create'] : [],
            isPlatformAdmin: role === 'platform',
          };
          return true;
        },
      },
      new PlatformAdminGuard(new Reflector()),
      new OrganizationRbacGuard(new Reflector()),
    );
    await app.init();
    httpServer = app.getHttpServer();
    prisma = app.get(PrismaService);
    await prisma.organizations.createMany({
      data: [
        { id: org1, name: 'Fixture one', state: null },
        { id: org2, name: 'Fixture two', state: 'Bihar' },
      ],
    });
    await prisma.users.create({
      data: { id: actor, email: 'feature-fixture@example.com' },
    });
  });
  afterAll(async () => {
    if (prisma) {
      await prisma.gst_rates.deleteMany({ where: { hsn_sac_code: code } });
      await prisma.audit_logs.deleteMany({ where: { actor_user_id: actor } });
      await prisma.organizations.deleteMany({
        where: { id: { in: [org1, org2] } },
      });
      await prisma.users.deleteMany({ where: { id: actor } });
    }
    await app?.close();
  });
  it('rejects unauthenticated and non-admin settings mutations', async () => {
    await request(httpServer)
      .patch('/api/v1/organizations/me')
      .send({ state: 'Bihar' })
      .expect(401);
    await request(httpServer)
      .patch('/api/v1/organizations/me')
      .set('x-fixture-role', 'member')
      .send({ state: 'Bihar' })
      .expect(403);
  });
  it('validates trimmed state and refuses caller-selected tenant ownership', async () => {
    for (const state of ['  ', 'x'.repeat(101)])
      await request(httpServer)
        .patch('/api/v1/organizations/me')
        .set('x-fixture-role', 'admin')
        .send({ state })
        .expect(400);
    await request(httpServer)
      .patch('/api/v1/organizations/me')
      .set('x-fixture-role', 'admin')
      .send({ state: 'Punjab', organizationId: org2 })
      .expect(400);
    await request(httpServer)
      .patch('/api/v1/organizations/me')
      .set('x-fixture-role', 'admin')
      .send({ state: ' Maharashtra ' })
      .expect(200);
    const saved = await request(httpServer)
      .get('/api/v1/organizations/me')
      .set('x-fixture-role', 'admin')
      .expect(200);
    expect((saved.body as { state: string }).state).toBe('Maharashtra');
    expect(
      (await prisma.organizations.findUniqueOrThrow({ where: { id: org2 } }))
        .state,
    ).toBe('Bihar');
  });
  it('allows authenticated GST reads but rejects org-admin writes and unsupported dates', async () => {
    await request(httpServer)
      .get('/api/v1/gst-rates')
      .set('x-fixture-role', 'member')
      .expect(200);
    await request(httpServer)
      .post('/api/v1/gst-rates')
      .set('x-fixture-role', 'admin')
      .send({ hsnSacCode: code, ratePercent: 18 })
      .expect(403);
    await request(httpServer)
      .post('/api/v1/gst-rates')
      .set('x-fixture-role', 'platform')
      .send({ hsnSacCode: code, ratePercent: 18, effectiveFrom: '2027-01-01' })
      .expect(400);
    await request(httpServer)
      .post('/api/v1/gst-rates')
      .set('x-fixture-role', 'platform')
      .send({ hsnSacCode: code, ratePercent: 18.5 })
      .expect(400);
  });
  it('serializes parallel shared rate changes and preserves every prior version', async () => {
    await Promise.all(
      [5, 12, 18, 28].map((ratePercent) =>
        request(httpServer)
          .post('/api/v1/gst-rates')
          .set('x-fixture-role', 'platform')
          .send({ hsnSacCode: code, ratePercent })
          .expect(201),
      ),
    );
    const rows = await prisma.gst_rates.findMany({
      where: { hsn_sac_code: code },
    });
    expect(rows).toHaveLength(4);
    expect(rows.filter((row) => row.effective_to === null)).toHaveLength(1);
    expect(
      await prisma.audit_logs.count({
        where: { actor_user_id: actor, action: 'gst_rate.create' },
      }),
    ).toBe(4);
  });
  it('retries the current rate without adding history or audit events', async () => {
    const active = await prisma.gst_rates.findFirstOrThrow({
      where: { hsn_sac_code: code, effective_to: null },
    });
    await request(httpServer)
      .post('/api/v1/gst-rates')
      .set('x-fixture-role', 'platform')
      .send({ hsnSacCode: code, ratePercent: active.rate_percent })
      .expect(201);
    expect(
      await prisma.gst_rates.count({ where: { hsn_sac_code: code } }),
    ).toBe(4);
    expect(
      await prisma.audit_logs.count({
        where: { actor_user_id: actor, action: 'gst_rate.create' },
      }),
    ).toBe(4);
  });
  it('rolls back both state and rate changes when audit cannot commit', async () => {
    const before = await prisma.gst_rates.findFirstOrThrow({
      where: { hsn_sac_code: code, effective_to: null },
    });
    await expect(
      app
        .get(GstRatesService)
        .create(
          { hsnSacCode: code, ratePercent: 0 },
          'nonexistent-fixture-actor',
        ),
    ).rejects.toThrow();
    expect(
      await prisma.gst_rates.count({ where: { hsn_sac_code: code } }),
    ).toBe(4);
    expect(
      (await prisma.gst_rates.findUniqueOrThrow({ where: { id: before.id } }))
        .effective_to,
    ).toBeNull();
    await expect(
      app
        .get(OrganizationsService)
        .updateState(org1, 'Punjab', 'nonexistent-fixture-actor'),
    ).rejects.toThrow();
    expect(
      (await prisma.organizations.findUniqueOrThrow({ where: { id: org1 } }))
        .state,
    ).toBe('Maharashtra');
  });
});
