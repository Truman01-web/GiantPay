import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { applyMigrations } from '../src/migrationRunner.js';
import { tokenHash } from '../src/security.js';
import { processPaymentWebhook } from '../src/payments/webhookProcessor.js';
import { FlutterwavePaymentProvider, type FlutterwaveHttpClient, type FlutterwaveVerifyResponse } from '../src/providers/flutterwaveProvider.js';
import { MemoryRateLimitStore } from '../src/rateLimit.js';
import { requireSafeTestDatabase } from './integrationGuard.js';

const url = process.env.TEST_DATABASE_URL ? requireSafeTestDatabase(process.env.TEST_DATABASE_URL).toString() : undefined;
const suite = url ? describe : describe.skip;
const schema = `payment_links_${randomUUID().replaceAll('-', '')}`;
let admin: pg.Pool, db: pg.Pool, app: Awaited<ReturnType<typeof buildApp>>;
const rateLimits = new MemoryRateLimitStore();
const initiatePayment = vi.fn<FlutterwaveHttpClient['initiateCheckout']>();
const verifyTransaction = vi.fn<FlutterwaveHttpClient['verifyTransaction']>();
const headers = (token = 'link-owner-token') => ({ cookie: `giantpay_session=${token}; giantpay_csrf=synthetic`, origin: 'http://127.0.0.1:5173', 'x-csrf-token': 'synthetic' });
const customer = { name: 'Synthetic Customer', phone: '+265991234567', email: 'customer@example.test' };
const transactionIds = new Map<string, number>();
let nextTransactionId = 1000;

function transactionId(reference: string): number {
  let id = transactionIds.get(reference);
  if (!id) {
    id = nextTransactionId++;
    transactionIds.set(reference, id);
  }
  return id;
}

function verified(reference: string, patch: Record<string, unknown> = {}): FlutterwaveVerifyResponse {
  return { status: 'success', message: '', data: { id: transactionId(reference), tx_ref: reference, flw_ref: 'synthetic', status: 'successful', currency: 'MWK', amount: 100, ...patch } } as FlutterwaveVerifyResponse;
}

suite('Payment Links backend', () => {
  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    db = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 20 });
    await applyMigrations(db);
    await db.query(`INSERT INTO merchants(id,name) VALUES('link-m1','Synthetic Merchant One'),('link-m2','Synthetic Merchant Two');
      INSERT INTO users(id,merchant_id,name,email,password_hash,role,permissions,email_verified_at) VALUES
      ('link-u1','link-m1','Owner One','link-one@example.test','synthetic','OWNER',ARRAY['payments.links:manage'],now()),
      ('link-u2','link-m2','Owner Two','link-two@example.test','synthetic','OWNER',ARRAY['payments.links:manage'],now());`);
    for (const [token, user] of [['link-owner-token', 'link-u1'], ['link-other-token', 'link-u2']]) {
      await db.query('INSERT INTO sessions(token_hash,user_id,expires_at,absolute_expires_at,last_seen_at) VALUES($1,$2,now()+interval \'1 hour\',now()+interval \'2 hours\',now())', [tokenHash(token!), user]);
    }
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: url!, PASSWORD_PEPPER: 'p'.repeat(32), COOKIE_SECRET: 'c'.repeat(32), FRONTEND_ORIGIN: 'http://127.0.0.1:5173', SANDBOX_WEBHOOK_SECRET: 's'.repeat(32) });
    const provider = new FlutterwavePaymentProvider('FLWSECK_TEST-synthetic-only', 'synthetic', 'synthetic-hash', 'http://127.0.0.1:4000', { initiateCheckout: initiatePayment, verifyTransaction });
    app = await buildApp(config, db, provider, undefined, rateLimits);
  });

  afterAll(async () => {
    await app?.close();
    await db?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin?.end();
  });

  beforeEach(async () => {
    await rateLimits.close();
    initiatePayment.mockReset().mockResolvedValue({ status: 'success', message: '', data: { link: 'https://checkout.flutterwave.com/synthetic' } });
    verifyTransaction.mockReset();
  });

  async function create(body: Record<string, unknown> = {}, key = randomUUID(), token = 'link-owner-token') {
    const payload = { name: `Synthetic link ${randomUUID()}`, mode: 'FIXED', amountMinor: 10000, currency: 'MWK', reusable: false, ...body };
    const response = await app.inject({ method: 'POST', url: '/v1/payment-links', headers: { ...headers(token), 'idempotency-key': key }, payload });
    return { response, payload };
  }

  async function submit(token: string, key = randomUUID()) {
    return app.inject({ method: 'POST', url: `/v1/checkout/${token}/submit`, headers: { 'idempotency-key': key }, payload: { channel: 'CARD', customer } });
  }

  async function webhook(reference: string, id = transactionId(reference)) {
    return app.inject({ method: 'POST', url: '/v1/webhooks/providers/flutterwave', headers: { 'verif-hash': 'synthetic-hash' }, payload: { event: 'charge.completed', data: { id, tx_ref: reference, flw_ref: 'synthetic', status: 'successful', currency: 'MWK', amount: 100, charged_amount: 100, customer: { phone_number: null } } } });
  }

  it('creates an owned link and replays the original result after a client timeout', async () => {
    const key = randomUUID(), { response: first, payload } = await create({}, key);
    expect(first.statusCode, first.body).toBe(201);
    const retry = await app.inject({ method: 'POST', url: '/v1/payment-links', headers: { ...headers(), 'idempotency-key': key }, payload });
    expect(retry.statusCode).toBe(201);
    expect(retry.json()).toEqual(first.json());
    expect((await db.query('SELECT count(*)::int n FROM payment_links WHERE id=$1', [first.json().id])).rows[0].n).toBe(1);
    expect((await db.query("SELECT count(*)::int n FROM audit_events WHERE resource_type='payment_link' AND resource_id=$1 AND action='PAYMENT_LINK_CREATED'", [first.json().id])).rows[0].n).toBe(1);
  });

  it('rejects a changed payload for the same merchant-scoped key', async () => {
    const key = randomUUID(), { payload } = await create({}, key);
    const conflict = await app.inject({ method: 'POST', url: '/v1/payment-links', headers: { ...headers(), 'idempotency-key': key }, payload: { ...payload, name: 'Changed synthetic link' } });
    expect(conflict.statusCode).toBe(409);
    expect((await db.query("SELECT count(*)::int n FROM idempotency_keys WHERE merchant_id='link-m1' AND operation='create-link' AND key=$1", [key])).rows[0].n).toBe(1);
    const otherMerchant = await create({}, key, 'link-other-token');
    expect(otherMerchant.response.statusCode).toBe(201);
  });

  it('validates amount, expiry, reusable capacity, currency and redirect destinations', async () => {
    for (const invalid of [
      { expiresAt: new Date(Date.now() - 60_000).toISOString() },
      { reusable: false, maxSuccessfulPayments: 2 },
      { maxSuccessfulPayments: 2_147_483_648 },
      { redirectUrl: 'javascript:alert(1)' },
      { redirectUrl: 'https://user:pass@example.test/return' },
      { redirectUrl: 'https://example.test/return#fragment' },
    ]) {
      const { response } = await create(invalid);
      expect(response.statusCode, response.body).toBe(422);
    }
    const { response: unsafeAmount } = await create({ amountMinor: Number.MAX_SAFE_INTEGER + 1 });
    expect(unsafeAmount.statusCode, unsafeAmount.body).toBe(422);
    const { response: unsupportedCurrency } = await create({ currency: 'USD' });
    expect(unsupportedCurrency.statusCode).toBe(422);
    const { response: accepted } = await create({ redirectUrl: 'https://merchant.example.test/paid', reusable: true, maxSuccessfulPayments: 5 });
    expect(accepted.statusCode, accepted.body).toBe(201);
  });

  it('serializes concurrent identical creates and returns one link', async () => {
    const key = randomUUID(), payload = { name: `Concurrent ${randomUUID()}`, mode: 'FIXED', amountMinor: 5000, currency: 'MWK', reusable: false };
    const responses = await Promise.all(Array.from({ length: 8 }, () => app.inject({ method: 'POST', url: '/v1/payment-links', headers: { ...headers(), 'idempotency-key': key }, payload })));
    expect(responses.every((response) => response.statusCode === 201)).toBe(true);
    expect(new Set(responses.map((response) => response.json().id)).size).toBe(1);
    expect((await db.query('SELECT count(*)::int n FROM payment_links WHERE name=$1', [payload.name])).rows[0].n).toBe(1);
  });

  it('rolls back link, idempotency receipt and audit event when creation fails, then permits retry', async () => {
    await db.query(`CREATE FUNCTION reject_test_link() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic insert failure'; END $$`);
    await db.query('CREATE TRIGGER reject_test_link BEFORE INSERT ON payment_links FOR EACH ROW EXECUTE FUNCTION reject_test_link()');
    const key = randomUUID(), payload = { name: `Failure ${randomUUID()}`, mode: 'FIXED', amountMinor: 10000, currency: 'MWK', reusable: false };
    const failed = await app.inject({ method: 'POST', url: '/v1/payment-links', headers: { ...headers(), 'idempotency-key': key }, payload });
    expect(failed.statusCode).toBe(500);
    await db.query('DROP TRIGGER reject_test_link ON payment_links');
    await db.query('DROP FUNCTION reject_test_link()');
    const retry = await app.inject({ method: 'POST', url: '/v1/payment-links', headers: { ...headers(), 'idempotency-key': key }, payload });
    expect(retry.statusCode, retry.body).toBe(201);
    expect((await db.query("SELECT count(*)::int n FROM idempotency_keys WHERE merchant_id='link-m1' AND operation='create-link' AND key=$1", [key])).rows[0].n).toBe(1);
  });

  it('enforces authentication and merchant ownership for link and payment history reads', async () => {
    const { response } = await create();
    const id = response.json().id;
    expect((await app.inject(`/v1/payment-links/${id}`)).statusCode).toBe(401);
    expect((await app.inject({ url: `/v1/payment-links/${id}`, headers: headers('link-other-token') })).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/payment-links/${id}/payments`, headers: headers('link-other-token') })).statusCode).toBe(404);
  });

  it('reports uncertain payment as pending, then paid only after verified webhook and ledger posting', async () => {
    const { response: created } = await create();
    const link = created.json();
    const started = await submit(new URL(link.url).pathname.split('/').at(-1)!);
    expect(started.statusCode, started.body).toBe(202);
    expect(started.json().status).toBe('PROCESSING');
    expect((await db.query('SELECT payment_link_id,status FROM payments WHERE reference=$1', [started.json().reference])).rows[0]).toMatchObject({ payment_link_id: link.id, status: 'PROCESSING' });
    const detail = await app.inject({ url: `/v1/payment-links/${link.id}`, headers: headers() });
    expect(detail.json().status).toBe('PENDING');
    expect(detail.json().pendingPaymentsCount).toBe(1);
    expect((await app.inject(new URL(link.url).pathname.replace('/checkout/', '/v1/checkout/'))).json().status).toBe('PENDING');
    const history = await app.inject({ url: `/v1/payment-links/${link.id}/payments`, headers: headers() });
    expect(history.json().data[0]).toMatchObject({ status: 'PROCESSING', attempts: [{ status: 'PROCESSING' }] });
    verifyTransaction.mockResolvedValue(verified(started.json().reference));
    expect((await webhook(started.json().reference)).statusCode).toBe(202);
    expect((await app.inject({ url: `/v1/payment-links/${link.id}`, headers: headers() })).json().status).toBe('PAID');
    expect((await app.inject(new URL(link.url).pathname.replace('/checkout/', '/v1/checkout/'))).json().status).toBe('PAID');
    expect((await webhook(started.json().reference)).statusCode).toBe(202);
    const stale = await processPaymentWebhook(db, 'flutterwave', { eventId: randomUUID(), eventType: 'payment.status.changed', paymentReference: started.json().reference, providerPaymentId: '123', status: 'FAILED', occurredAt: new Date().toISOString() }, Buffer.from('synthetic delayed event'));
    expect(stale.outcome).toBe('INVALID_TRANSITION');
    expect((await app.inject({ url: `/v1/payment-links/${link.id}`, headers: headers() })).json().status).toBe('PAID');
    expect((await db.query("SELECT count(*)::int n FROM journal_entries WHERE source_type='PAYMENT_SUCCESS' AND source_id=(SELECT id FROM payments WHERE reference=$1)", [started.json().reference])).rows[0].n).toBe(1);
  });

  it('makes failed attempts retryable, but refuses a second attempt once a one-time link is paid', async () => {
    const { response: created } = await create();
    const token = new URL(created.json().url).pathname.split('/').at(-1)!;
    const first = await submit(token);
    await processPaymentWebhook(db, 'flutterwave', { eventId: randomUUID(), eventType: 'payment.status.changed', paymentReference: first.json().reference, providerPaymentId: '123', status: 'FAILED', occurredAt: new Date().toISOString() }, Buffer.from('synthetic verified failure event'));
    expect((await app.inject({ url: `/v1/payment-links/${created.json().id}`, headers: headers() })).json().status).toBe('ACTIVE');
    const second = await submit(token);
    expect(second.statusCode).toBe(202);
    const providerId = transactionId(second.json().reference);
    verifyTransaction.mockResolvedValueOnce(verified(second.json().reference, { id: providerId }));
    expect((await webhook(second.json().reference, providerId)).statusCode).toBe(202);
    expect((await submit(token)).statusCode).toBe(409);
    expect((await app.inject({ url: `/v1/payment-links/${created.json().id}`, headers: headers() })).json().status).toBe('PAID');
  });

  it('allows configured reusable capacity, then reports paid at its cap', async () => {
    const { response: created } = await create({ reusable: true, maxSuccessfulPayments: 2 });
    const token = new URL(created.json().url).pathname.split('/').at(-1)!;
    const first = await submit(token);
    verifyTransaction.mockResolvedValueOnce(verified(first.json().reference));
    expect((await webhook(first.json().reference)).statusCode).toBe(202);
    expect((await app.inject({ url: `/v1/payment-links/${created.json().id}`, headers: headers() })).json().status).toBe('ACTIVE');
    const second = await submit(token);
    expect(second.statusCode).toBe(202);
    const providerId = transactionId(second.json().reference);
    verifyTransaction.mockResolvedValueOnce(verified(second.json().reference, { id: providerId }));
    expect((await webhook(second.json().reference, providerId)).statusCode).toBe(202);
    expect((await app.inject({ url: `/v1/payment-links/${created.json().id}`, headers: headers() })).json().status).toBe('PAID');
    expect((await submit(token)).statusCode).toBe(409);
  });

  it('prevents public checkout from bypassing expiry or disable state', async () => {
    const { response: expired } = await create({ expiresAt: new Date(Date.now() + 60_000).toISOString() });
    await db.query("UPDATE payment_links SET expires_at=now()-interval '1 second' WHERE id=$1", [expired.json().id]);
    const expiredPath = new URL(expired.json().url).pathname.replace('/checkout/', '/v1/checkout/');
    expect((await app.inject(expiredPath)).json().status).toBe('EXPIRED');
    expect((await submit(new URL(expired.json().url).pathname.split('/').at(-1)!)).statusCode).not.toBe(202);

    const { response: disabled } = await create();
    const disabledResult = await app.inject({ method: 'PATCH', url: `/v1/payment-links/${disabled.json().id}`, headers: headers(), payload: { status: 'DISABLED' } });
    expect(disabledResult.json().status).toBe('DISABLED');
    expect((await db.query("SELECT count(*)::int n FROM audit_events WHERE resource_id=$1 AND action='PAYMENT_LINK_DISABLED'", [disabled.json().id])).rows[0].n).toBe(1);
    const disabledPath = new URL(disabled.json().url).pathname.replace('/checkout/', '/v1/checkout/');
    expect((await app.inject(disabledPath)).json().status).toBe('DISABLED');
    expect((await submit(new URL(disabled.json().url).pathname.split('/').at(-1)!)).statusCode).not.toBe(202);
  });

  it('keeps pending counts when a link is disabled during an in-flight payment', async () => {
    const { response: created } = await create();
    const token = new URL(created.json().url).pathname.split('/').at(-1)!;
    const pending = await submit(token);
    expect(pending.statusCode).toBe(202);
    const disabled = await app.inject({ method: 'PATCH', url: `/v1/payment-links/${created.json().id}`, headers: headers(), payload: { status: 'DISABLED' } });
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json()).toMatchObject({ status: 'DISABLED', pendingPaymentsCount: 1 });
  });
});
