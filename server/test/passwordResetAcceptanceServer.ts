// Isolated browser fixture: synthetic user, disposable PostgreSQL schema,
// loopback Redis rate limits, and an in-memory SMTP test transport only.
import { randomBytes, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import pg from 'pg';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { applyMigrations } from '../src/migrationRunner.js';
import { OutboxWorker } from '../src/outbox/outboxWorker.js';
import { SmtpPasswordResetEmailPublisher } from '../src/passwordResetEmail.js';
import { RedisRateLimitStore } from '../src/rateLimit.js';
import { requireSafeTestDatabase } from './integrationGuard.js';

const databaseUrl = requireSafeTestDatabase(process.env.TEST_DATABASE_URL).toString();
const redisUrl = process.env.TEST_REDIS_URL;
if (!redisUrl) throw new Error('Disposable Redis is required for password-reset browser acceptance.');

const schema = `password_reset_acceptance_${randomUUID().replaceAll('-', '')}`;
const frontendOrigin = process.env.TEST_FRONTEND_ORIGIN ?? 'http://127.0.0.1:4191';
const apiPort = Number(process.env.TEST_API_PORT ?? 4021);
const admin = new pg.Pool({ connectionString: databaseUrl });
await admin.query(`CREATE SCHEMA ${schema}`);
const db = new pg.Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}` });
const limits = await RedisRateLimitStore.connect(redisUrl);
let app: Awaited<ReturnType<typeof buildApp>> | undefined;
let resetLink: string | null = null;
let closed = false;

const secret = () => randomBytes(48).toString('base64url');
const isLoopback = (ip: string) => {
  const normalized = ip.toLowerCase().replace(/^::ffff:/, '');
  return normalized === '127.0.0.1' || normalized === '::1';
};
const pepper = secret();
const config = loadConfig({
  NODE_ENV: 'development',
  DEPLOYMENT_ENVIRONMENT: 'local',
  DATABASE_URL: databaseUrl,
  PASSWORD_PEPPER: pepper,
  COOKIE_SECRET: secret(),
  WEBHOOK_SECRET_KEY: secret(),
  FRONTEND_ORIGIN: frontendOrigin,
  STAFF_FRONTEND_ORIGIN: frontendOrigin,
  PAYMENT_PROVIDER: 'sandbox',
  SANDBOX_WEBHOOK_SECRET: secret(),
  RATE_LIMIT_NAMESPACE: schema,
  EXTERNAL_DELIVERY_ENABLED: 'true',
  EMAIL_PROVIDER: 'smtp',
  SMTP_HOST: 'smtp.example.invalid',
  SMTP_PORT: '465',
  SMTP_USER: 'synthetic-test-user',
  SMTP_PASSWORD: secret(),
  SMTP_FROM: 'GiantPay <noreply@giantpay.mw>',
  SMTP_SECURE: 'true',
  LOG_LEVEL: 'fatal',
  OUTBOX_WORKER_ENABLED: 'false',
  REAL_PAYOUTS_ENABLED: 'false',
});

try {
  await applyMigrations(db);
  const oldPassword = 'Synthetic-browser-password-26!';
  const passwordHash = await argon2.hash(oldPassword + pepper);
  await db.query(`INSERT INTO merchants(id,name) VALUES('password-reset-merchant','Password Reset Browser Merchant')`);
  await db.query(
    `INSERT INTO users(id,merchant_id,name,email,normalized_email,password_hash,role,permissions,email_verified_at)
     VALUES('password-reset-owner','password-reset-merchant','Synthetic Reset User','reset-owner@example.test','reset-owner@example.test',$1,'OWNER',ARRAY['payments:read']::text[],now())`,
    [passwordHash],
  );

  const sender = async (message: { text: string }) => {
    const match = message.text.match(/https?:\/\/[^\s<>"']+/);
    if (!match) throw new Error('Synthetic reset email did not include a link.');
    resetLink = match[0];
  };
  const publisher = new SmtpPasswordResetEmailPublisher(db, config, sender);
  const worker = new OutboxWorker(db, publisher);
  app = await buildApp(config, db, undefined, undefined, limits);

  // These routes exist only in this loopback-bound test fixture. They expose
  // neither production mailboxes nor real account data.
  app.post('/__test__/process-outbox', async (request, reply) => {
    if (!isLoopback(request.ip)) return reply.code(404).send();
    const processed = await worker.runOnce();
    const pending = await db.query(`SELECT count(*)::int AS count FROM outbox_events WHERE status='PENDING'`);
    return { processed, pending: pending.rows[0].count };
  });
  app.get('/__test__/reset-message', async (request, reply) => {
    if (!isLoopback(request.ip)) return reply.code(404).send();
    return { link: resetLink };
  });
  app.post('/__test__/expire-latest-reset', async (request, reply) => {
    if (!isLoopback(request.ip)) return reply.code(404).send();
    const result = await db.query(
      `UPDATE password_reset_requests SET expires_at=now()-interval '1 minute',used_at=NULL
        WHERE id=(SELECT id FROM password_reset_requests WHERE user_id='password-reset-owner' ORDER BY created_at DESC LIMIT 1)
        RETURNING id`,
    );
    return { expired: result.rowCount === 1 };
  });

  await app.listen({ port: apiPort, host: '127.0.0.1' });
} catch (error) {
  await app?.close().catch(() => undefined);
  await limits.close().catch(() => undefined);
  await db.end().catch(() => undefined);
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => undefined);
  await admin.end().catch(() => undefined);
  throw error;
}

async function close() {
  if (closed) return;
  closed = true;
  await app?.close();
  await limits.close();
  await db.end();
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.end();
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    void close().finally(() => process.exit(0));
  });
}
