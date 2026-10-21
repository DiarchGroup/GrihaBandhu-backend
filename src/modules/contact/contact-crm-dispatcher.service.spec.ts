import { createServer, Server } from 'node:http';
import { once } from 'node:events';
import { AddressInfo } from 'node:net';
import { createHash } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Diarch360Adapter } from '../../infrastructure/diarch360/diarch360.adapter';
import { ContactController } from './contact.controller';
import { ContactService } from './contact.service';
import { ContactCrmSyncService } from './contact-crm-sync.service';
import { ContactCrmDispatcherService } from './contact-crm-dispatcher.service';
import { ContactCrmDispatchState, retryAt } from './contact-crm-dispatch-state';

// Isolated durable-store fixture shared across worker instances. The provider is a
// loopback HTTP contract fixture; no production database or CRM is used.
type Row = Record<string, unknown>;
function storeFixture() {
  const contacts = new Map<string, Row>();
  const outbox = new Map<string, Row>();
  const events: Row[] = [];
  const matches = (row: Row, query: Row): boolean =>
    Object.entries(query).every(([key, value]) => {
      if (key === 'AND') return (value as Row[]).every((q) => matches(row, q));
      if (key === 'OR') return (value as Row[]).some((q) => matches(row, q));
      if (key === 'contact')
        return matches(contacts.get(row.contact_id as string)!, value as Row);
      const actual = row[key];
      if (value && typeof value === 'object' && !(value instanceof Date)) {
        const ops = value as Row;
        if (ops.in) return (ops.in as unknown[]).includes(actual);
        if (ops.lte)
          return actual !== null && +(actual as Date) <= +(ops.lte as Date);
        if (ops.gte) return +(actual as Date) >= +(ops.gte as Date);
      }
      return value === undefined || actual === value;
    });
  const prisma = {
    contact_messages: {
      findUnique: jest.fn(({ where }: Row) =>
        Promise.resolve(
          structuredClone(
            [...contacts.values()].find((row) => matches(row, where as Row)) ??
              null,
          ),
        ),
      ),
      create: jest.fn(({ data }: Row) => {
        const input = data as Row;
        const delivery = (input.crm_delivery as Row).create as Row;
        const row: Row = {
          ...input,
          crm_delivery: {
            ...delivery,
            contact_id: input.id,
            created_at: new Date(),
            attempts: 0,
            lease_until: null,
            lease_token: null,
          },
        };
        contacts.set(input.id as string, row);
        outbox.set(input.id as string, row.crm_delivery as Row);
        return Promise.resolve(row);
      }),
    },
    contact_crm_outbox: {
      findMany: jest.fn(({ where, take }: Row) =>
        Promise.resolve(
          [...outbox.values()]
            .filter((row) => matches(row, where as Row))
            .slice(0, take as number),
        ),
      ),
      updateMany: jest.fn(({ where, data }: Row) => {
        const rows = [...outbox.values()].filter((row) =>
          matches(row, where as Row),
        );
        for (const row of rows)
          for (const [key, value] of Object.entries(data as Row)) {
            row[key] =
              value && typeof value === 'object' && 'increment' in value
                ? (row[key] as number) +
                  (value as { increment: number }).increment
                : value;
          }
        return Promise.resolve({ count: rows.length });
      }),
    },
    contact_events: {
      create: jest.fn(({ data }: Row) => {
        events.push(data as Row);
        return Promise.resolve(data);
      }),
    },
    $transaction: (callback: (tx: unknown) => unknown): unknown =>
      callback(prisma),
  };
  return { contacts, outbox, events, prisma };
}

const token = 'isolated-test-credential-not-a-real-token';
const body = {
  name: 'Isolated Fixture',
  phone: '+14155550101',
  email: 'fixture@example.invalid',
  helpType: 'Construction',
  source: 'hero',
  intent: 'construction',
  consentToContact: true,
  idempotencyKey: 'a364087b-e862-4d9e-80bd-e8d37ca549e7',
};

describe('automatic durable public enquiry to CRM contract', () => {
  let provider: Server;
  let origin: string;
  let receipts: Map<string, { fingerprint: string; leadId: string }>;
  let calls: string[];
  let loseAcknowledgement: boolean;
  let reject: boolean;
  beforeEach(async () => {
    calls = [];
    receipts = new Map();
    loseAcknowledgement = false;
    reject = false;
    provider = createServer((req, res) => {
      expect(req.url).toBe('/api/internal/grihabandhu/leads');
      expect(req.headers['x-grihabandhu-token']).toBe(token);
      let raw = '';
      req.on('data', (chunk: Buffer) => {
        raw += chunk.toString();
      });
      req.on('end', () => {
        const payload = JSON.parse(raw) as { externalInquiryId: string };
        calls.push(payload.externalInquiryId);
        if (reject) {
          res.writeHead(400).end();
          return;
        }
        const fingerprint = createHash('sha256').update(raw).digest('hex');
        const prior = receipts.get(payload.externalInquiryId);
        if (prior && prior.fingerprint !== fingerprint) {
          res.writeHead(409).end();
          return;
        }
        const receipt = prior ?? { fingerprint, leadId: 'a'.repeat(24) };
        receipts.set(payload.externalInquiryId, receipt);
        if (loseAcknowledgement) {
          res.writeHead(503).end();
          return;
        }
        res.writeHead(prior ? 200 : 201, {
          'content-type': 'application/json',
        });
        res.end(
          JSON.stringify({
            leadId: receipt.leadId,
            externalInquiryId: payload.externalInquiryId,
          }),
        );
      });
    }).listen(0, '127.0.0.1');
    await once(provider, 'listening');
    origin = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  });

  function setup(
    store = storeFixture(),
    overrides: Record<string, unknown> = {},
  ) {
    const config = new ConfigService({
      diarch360: {
        enabled: true,
        baseUrl: origin,
        token,
        autoDispatchEnabled: true,
        autoDispatchFrom: '2026-01-01T00:00:00Z',
        autoIncludeReferences: [],
        ...overrides,
      },
    });
    const state = new ContactCrmDispatchState(config);
    const adapter = new Diarch360Adapter(config);
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const sync = new ContactCrmSyncService(
      store.prisma as never,
      adapter,
      audit as never,
      state,
    );
    const service = new ContactService(store.prisma as never, audit as never);
    const worker = new ContactCrmDispatcherService(
      store.prisma as never,
      sync,
      adapter,
      state,
    );
    return { store, config, state, adapter, audit, sync, service, worker };
  }

  it('captures through the anonymous HTTP route and delivers without admin or manual sync', async () => {
    const f = setup();
    const module = await Test.createTestingModule({
      controllers: [ContactController],
      providers: [
        { provide: ContactService, useValue: f.service },
        { provide: ContactCrmSyncService, useValue: f.sync },
      ],
    }).compile();
    const app: INestApplication = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    try {
      const first = await request(app.getHttpServer() as Server)
        .post('/api/v1/contact')
        .send(body)
        .expect(201);
      const reference = (first.body as { reference: string }).reference;
      await f.worker.poll();
      expect(calls).toEqual([reference]);
      expect(f.store.outbox.get(reference)).toMatchObject({
        status: 'synced',
        crm_lead_id: 'a'.repeat(24),
      });
      expect(
        f.store.events.find((row) => row.action === 'crm.attempt'),
      ).toMatchObject({
        actor_id: undefined,
        after_json: { mode: 'automatic' },
      });
      const retry = await request(app.getHttpServer() as Server)
        .post('/api/v1/contact')
        .send(body)
        .expect(201);
      expect(retry.body).toEqual(first.body);
      await f.worker.poll();
      expect(calls).toHaveLength(1);
      expect(
        f.sync.status({ id: 'admin', isPlatformAdmin: true } as never),
      ).toMatchObject({
        automaticDelivery: true,
        automaticDispatch: { lastBatch: { selected: 0 } },
      });
    } finally {
      await app.close();
    }
  });

  it('persists exponential backoff, survives worker restart and recovers a lost response with the same CRM ID', async () => {
    const f = setup();
    const { reference } = await f.service.create(body);
    loseAcknowledgement = true;
    await f.worker.poll();
    const row = f.store.outbox.get(reference)!;
    expect(row.status).toBe('uncertain');
    expect(row.attempts).toBe(1);
    expect(+(row.lease_until as Date)).toBeGreaterThan(Date.now() + 25_000);
    const restarted = setup(f.store);
    await restarted.worker.poll();
    expect(calls).toHaveLength(1);
    row.lease_until = new Date(0);
    loseAcknowledgement = false;
    await restarted.worker.poll();
    expect(calls).toEqual([reference, reference]);
    expect(receipts.size).toBe(1);
    expect(row).toMatchObject({
      status: 'synced',
      attempts: 2,
      lease_token: null,
      lease_until: null,
    });
  });

  it('fences concurrent workers and recovers an expired lease after a crash', async () => {
    const f = setup();
    const { reference } = await f.service.create(body);
    await Promise.all([f.worker.poll(), setup(f.store).worker.poll()]);
    expect(calls).toHaveLength(1);
    const row = f.store.outbox.get(reference)!;
    Object.assign(row, {
      status: 'sending',
      lease_token: 'crashed-worker',
      lease_until: new Date(0),
    });
    await setup(f.store).worker.poll();
    expect(calls).toEqual([reference, reference]);
    expect(receipts.size).toBe(1);
    expect(row.status).toBe('synced');
  });

  it('excludes historical and unconsented rows; exact approved references bypass only cutoff', async () => {
    const f = setup();
    const old = await f.service.create(body);
    f.store.outbox.get(old.reference)!.created_at = new Date(
      '2020-01-01T00:00:00Z',
    );
    const noConsent = await f.service.create({
      ...body,
      idempotencyKey: undefined,
      consentToContact: false,
    });
    const future = setup(f.store, {
      autoIncludeReferences: [old.reference, noConsent.reference],
    });
    await f.worker.poll();
    expect(calls).toHaveLength(0);
    await future.worker.poll();
    expect(calls).toEqual([old.reference]);
    expect(f.store.outbox.get(noConsent.reference)!.status).toBe(
      'blocked_consent',
    );
  });

  it('leaves permanent rejection for admin review, whose explicit retry remains available', async () => {
    const f = setup();
    const { reference } = await f.service.create(body);
    reject = true;
    await f.worker.poll();
    expect(f.store.outbox.get(reference)).toMatchObject({
      status: 'failed',
      last_error_code: 'rejected',
    });
    reject = false;
    await f.worker.poll();
    expect(calls).toHaveLength(1);
    await f.sync.dispatch(reference, {
      id: 'admin',
      isPlatformAdmin: true,
    } as never);
    expect(f.store.outbox.get(reference)!.status).toBe('synced');
  });

  it('fails closed without a cutoff or enabled flag and preserves queue on database failure', async () => {
    const f = setup();
    await f.service.create(body);
    await setup(f.store, { autoDispatchFrom: '' }).worker.poll();
    await setup(f.store, { autoDispatchEnabled: false }).worker.poll();
    expect(calls).toHaveLength(0);
    f.store.prisma.contact_crm_outbox.findMany.mockRejectedValueOnce(
      new Error('secret-canary-not-to-be-logged'),
    );
    await f.worker.poll();
    expect(f.state.lastErrorCode).toBe('poll_failed');
    await f.worker.poll();
    expect(calls).toHaveLength(1);
  });

  it('bounds retry growth and waits for work on graceful shutdown', async () => {
    const now = new Date('2026-10-21T00:00:00Z');
    expect(+retryAt(1, now) - +now).toBe(30_000);
    expect(+retryAt(2, now) - +now).toBe(60_000);
    expect(+retryAt(10000, now) - +now).toBe(3_600_000);
    const f = setup();
    await f.worker.onModuleDestroy();
    await f.worker.poll();
    expect(f.store.prisma.contact_crm_outbox.findMany).not.toHaveBeenCalled();
  });
  it('recovers when CRM accepted but the local acknowledgement transaction failed', async () => {
    const f = setup();
    const { reference } = await f.service.create(body);
    const transaction = f.store.prisma.$transaction;
    let fail = true;
    f.store.prisma.$transaction = (callback) => {
      if (fail) {
        fail = false;
        throw new Error('isolated database interruption');
      }
      return transaction(callback);
    };
    await f.worker.poll();
    expect(receipts.size).toBe(1);
    expect(f.store.outbox.get(reference)!.status).toBe('sending');
    f.store.outbox.get(reference)!.lease_until = new Date(0);
    await setup(f.store).worker.poll();
    expect(receipts.size).toBe(1);
    expect(calls).toEqual([reference, reference]);
    expect(f.store.outbox.get(reference)!.status).toBe('synced');
  });

  it('recovers after audit storage fails before the provider send', async () => {
    const f = setup();
    const { reference } = await f.service.create(body);
    f.audit.record.mockRejectedValueOnce(new Error('isolated audit outage'));
    await f.worker.poll();
    expect(calls).toHaveLength(0);
    expect(f.store.outbox.get(reference)!.status).toBe('sending');
    f.store.outbox.get(reference)!.lease_until = new Date(0);
    await setup(f.store).worker.poll();
    expect(calls).toEqual([reference]);
    expect(f.store.outbox.get(reference)!.status).toBe('synced');
  });

  it('limits each batch and starts/stops the actual polling lifecycle', async () => {
    const f = setup();
    for (let i = 0; i < 11; i++)
      await f.service.create({ ...body, idempotencyKey: undefined });
    await f.worker.poll();
    expect(calls).toHaveLength(10);
    await f.worker.poll();
    expect(calls).toHaveLength(11);
    jest.useFakeTimers();
    const empty = setup();
    try {
      empty.worker.onApplicationBootstrap();
      await jest.advanceTimersByTimeAsync(0);
      expect(
        empty.store.prisma.contact_crm_outbox.findMany,
      ).toHaveBeenCalledTimes(1);
      await empty.worker.onModuleDestroy();
      await jest.advanceTimersByTimeAsync(30_000);
      expect(
        empty.store.prisma.contact_crm_outbox.findMany,
      ).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
