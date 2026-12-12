import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { z } from 'zod';

const optionalText = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).optional(),
);
const optionalSecret = z.preprocess(
  (value) => (typeof value === 'string' && value.length === 0 ? undefined : value),
  z.string().min(1).optional(),
);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DEPLOYMENT_ENVIRONMENT: z.enum(['local', 'sandbox', 'production']).default('local'),
  ONBOARDING_EVIDENCE_MODE: z.enum(['secure_binary', 'sandbox_metadata']).default('secure_binary'),
  EVIDENCE_STORAGE_ROOT: optionalText,
  EVIDENCE_ENCRYPTION_KEY: optionalSecret,
  EVIDENCE_ENCRYPTION_KEY_ID: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/).default('v1'),
  EVIDENCE_DECRYPTION_KEYS: optionalSecret,
  MALWARE_SCANNER_URL: optionalText,
  MALWARE_SCANNER_TOKEN: optionalSecret,
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  PASSWORD_PEPPER: z.string().min(32),
  COOKIE_SECRET: z.string().min(32),
  FRONTEND_ORIGIN: z.string().url(),
  STAFF_FRONTEND_ORIGIN: z.string().url().default('http://127.0.0.1:5174'),
  REDIS_URL: z.string().url().optional(),
  TRUSTED_PROXIES: z.string().default(''),
  COOKIE_SECURE: z.enum(['true','false']).optional().transform((value) => value === 'true'),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(720).default(24),
  RATE_LIMIT_NAMESPACE: z.string().regex(/^[A-Za-z0-9:_-]+$/).default('giantpay:rate-limit'),
  RATE_LIMIT_GENERAL_MAX: z.coerce.number().int().positive().default(300),
  RATE_LIMIT_GENERAL_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
  PAYMENT_PROVIDER: z.enum(['sandbox', 'flutterwave', 'onekhusa']).default('sandbox'),
  SANDBOX_WEBHOOK_SECRET: z.string().min(32),
  // Flutterwave v3 credentials. Required when PAYMENT_PROVIDER=flutterwave.
  // Never commit real values; supply via environment variables or mounted secrets.
  // Sandbox test credentials are safe to store in .env.local (gitignored).
  FLW_SECRET_KEY: optionalSecret,
  FLW_PUBLIC_KEY: optionalSecret,
  // Secret Hash configured in Flutterwave Dashboard → Settings → Webhooks.
  // Used for verif-hash header verification on incoming webhooks.
  FLW_SECRET_HASH: optionalSecret,
  // Backend base URL for Flutterwave redirect callbacks.
  // e.g. http://127.0.0.1:4000 (local) or https://api.giantpay.mw (production).
  FLW_REDIRECT_BASE_URL: optionalText,
  // OneKhusa credentials. Required when PAYMENT_PROVIDER=onekhusa.
  // Never commit real values; supply via environment variables or mounted secrets.
  // Sandbox test credentials are safe to store in .env.local (gitignored).
  ONEKHUSA_API_KEY: optionalSecret,
  ONEKHUSA_API_SECRET: optionalSecret,
  // Settings → Profile in the OneKhusa portal.
  ONEKHUSA_ORGANISATION_ID: optionalText,
  // Merchants menu in the OneKhusa portal (8-digit account number).
  ONEKHUSA_MERCHANT_ACCOUNT_NUMBER: z.coerce.number().int().min(10_000_000).max(99_999_999).optional(),
  // Connectors in the OneKhusa portal — Airtel Money and TNM Mpamba are
  // separate connector IDs; the provider picks one by phone-number prefix.
  ONEKHUSA_AIRTEL_CONNECTOR_ID: z.coerce.number().int().positive().optional(),
  ONEKHUSA_TNM_CONNECTOR_ID: z.coerce.number().int().positive().optional(),
  // OneKhusa's "capturedBy" field is the operator/service-account email that
  // captured the transaction, not the paying customer's email.
  ONEKHUSA_CAPTURED_BY_EMAIL: optionalText,
  // Per-event webhook secrets from Developers → Webhooks → Manage → View —
  // NOT the API Secret. Each of pushpayment.success/.failed/.reversed has
  // its own secret.
  ONEKHUSA_WEBHOOK_SECRET_SUCCESS: optionalSecret,
  ONEKHUSA_WEBHOOK_SECRET_FAILED: optionalSecret,
  ONEKHUSA_WEBHOOK_SECRET_REVERSED: optionalSecret,
  ONEKHUSA_PAYOUTS_ENABLED: z.enum(['true','false']).default('false').transform(value=>value==='true'),
  ONEKHUSA_PAYOUT_RECOVERY_ENABLED: z.enum(['true','false']).default('false').transform(value=>value==='true'),
  ONEKHUSA_PAYOUT_BASE_URL: z.string().url().default('https://api.onekhusa.com/sandbox/v1'),
  // OneKhusa's API uses levelNumber 1 (initiator), 2 (initiator + approver),
  // or 3 (initiator + reviewer + approver). These are not the eye-count labels.
  ONEKHUSA_PAYOUT_AUTH_LEVEL: z.coerce.number().int().refine(value => [1,2,3].includes(value)).optional(),
  ONEKHUSA_PAYOUT_FEE_DEDUCTION_RULE: z.enum(['CC','CM']).optional(),
  ONEKHUSA_PAYOUT_CONNECTORS_JSON: z.string().default('[]'),
  ONEKHUSA_PAYOUT_MAX_AMOUNT_MINOR: z.coerce.number().int().positive().optional(),
  ONEKHUSA_PAYOUT_DAILY_LIMIT_MINOR: z.coerce.number().int().positive().optional(),
  // Explicit GiantPay merchant pricing. Zero is valid only when deliberately configured.
  PAYOUT_MERCHANT_FEE_BPS: z.coerce.number().int().min(0).max(10000).optional(),
  PAYOUT_MERCHANT_FEE_FIXED_MINOR: z.coerce.number().int().min(0).optional(),
  PAYOUT_BENEFICIARY_ENCRYPTION_KEY: optionalSecret,
  ONEKHUSA_PAYOUT_WEBHOOK_SECRET_SUCCESS: optionalSecret,
  ONEKHUSA_PAYOUT_WEBHOOK_SECRET_FAILED: optionalSecret,
  ONEKHUSA_PAYOUT_WEBHOOK_SECRET_REVERSED: optionalSecret,
  WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().positive().max(900).default(300),
  OUTBOX_WORKER_ENABLED: z.enum(['true','false']).default('false').transform((value) => value === 'true'),
  OUTBOX_POLL_MS: z.coerce.number().int().min(100).max(60_000).default(1000),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().max(720).default(12),
  WEBHOOK_SECRET_KEY: z.string().min(32).optional(),
  WEBHOOK_ALLOW_HTTP_DEVELOPMENT: z.enum(['true','false']).default('false').transform(v=>v==='true'),
  WEBHOOK_DELIVERY_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(5000),
  WEBHOOK_MAX_RESPONSE_BYTES: z.coerce.number().int().min(1024).max(65536).default(8192),
  WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(8),
  LOG_LEVEL: z.enum(['fatal','error','warn','info','debug']).default('info'),
  HEALTH_CHECK_TIMEOUT_MS: z.coerce.number().int().min(100).max(10_000).default(1500),
  WORKER_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  PAYMENT_RECOVERY_ENABLED: z.enum(['true','false']).default('false').transform(value => value === 'true'),
  WORKER_LEASE_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
  GRACEFUL_SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(15_000),
  EXTERNAL_DELIVERY_ENABLED: z.enum(['true','false']).default('false').transform(value=>value==='true'),
  EMAIL_PROVIDER: z.enum(['smtp']).optional(),
  SMTP_HOST: optionalText,
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
  SMTP_SECURE: z.enum(['true','false']).default('true').transform(value=>value==='true'),
  SMTP_USER: optionalText,
  SMTP_PASSWORD: optionalSecret,
  SMTP_FROM: optionalText,
  SMTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30_000).default(5000),
  REAL_PAYOUTS_ENABLED: z.literal('false').default('false').transform(()=>false),
});

export type Config = Omit<z.output<typeof schema>, 'DEPLOYMENT_ENVIRONMENT' | 'ONBOARDING_EVIDENCE_MODE' | 'EVIDENCE_ENCRYPTION_KEY_ID'> & {
  DEPLOYMENT_ENVIRONMENT?: 'local' | 'sandbox' | 'production';
  ONBOARDING_EVIDENCE_MODE?: 'secure_binary' | 'sandbox_metadata';
  EVIDENCE_ENCRYPTION_KEY_ID?: string;
};

const mountedSecrets = [
  'DATABASE_URL', 'REDIS_URL', 'PASSWORD_PEPPER', 'COOKIE_SECRET',
  'SANDBOX_WEBHOOK_SECRET', 'WEBHOOK_SECRET_KEY', 'SMTP_PASSWORD',
  'FLW_SECRET_KEY', 'FLW_PUBLIC_KEY', 'FLW_SECRET_HASH',
  'ONEKHUSA_API_KEY', 'ONEKHUSA_API_SECRET',
  'ONEKHUSA_WEBHOOK_SECRET_SUCCESS', 'ONEKHUSA_WEBHOOK_SECRET_FAILED', 'ONEKHUSA_WEBHOOK_SECRET_REVERSED',
  'ONEKHUSA_PAYOUT_WEBHOOK_SECRET_SUCCESS', 'ONEKHUSA_PAYOUT_WEBHOOK_SECRET_FAILED', 'ONEKHUSA_PAYOUT_WEBHOOK_SECRET_REVERSED',
  'PAYOUT_BENEFICIARY_ENCRYPTION_KEY',
  'EVIDENCE_ENCRYPTION_KEY', 'EVIDENCE_DECRYPTION_KEYS', 'MALWARE_SCANNER_TOKEN',
] as const;

export function resolveMountedSecrets(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const resolved = { ...source };
  for (const name of mountedSecrets) {
    const file = source[`${name}_FILE`];
    if (!file) continue;
    if (source[name]) throw new Error(`${name} and ${name}_FILE cannot both be set`);
    let value: string;
    try { value = readFileSync(file, 'utf8').trim(); }
    catch { throw new Error(`Unable to read mounted secret for ${name}`); }
    if (!value) throw new Error(`Mounted secret for ${name} is empty`);
    resolved[name] = value;
  }
  return resolved;
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): z.output<typeof schema> {
  const resolved = resolveMountedSecrets(source);
  if (resolved.NODE_ENV === 'production' && !resolved.DEPLOYMENT_ENVIRONMENT) resolved.DEPLOYMENT_ENVIRONMENT = 'production';
  const config = schema.parse(resolved);
  const frontendOrigin = new URL(config.FRONTEND_ORIGIN);
  if (frontendOrigin.username || frontendOrigin.password || frontendOrigin.pathname !== '/' || frontendOrigin.search || frontendOrigin.hash || !['http:', 'https:'].includes(frontendOrigin.protocol)) throw new Error('FRONTEND_ORIGIN must be a credential-free HTTP(S) origin without a path, query or fragment');
  if (frontendOrigin.protocol === 'http:' && (config.DEPLOYMENT_ENVIRONMENT !== 'local' || !['localhost', '127.0.0.1', '[::1]'].includes(frontendOrigin.hostname))) throw new Error('FRONTEND_ORIGIN must use HTTPS except for local loopback development');
  config.FRONTEND_ORIGIN = frontendOrigin.origin;
  if (config.NODE_ENV === 'production' && !/[?&]sslmode=(require|verify-ca|verify-full)(?:&|$)/i.test(config.DATABASE_URL)) throw new Error('DATABASE_URL must require TLS in production');
  if (config.NODE_ENV === 'production' && (!config.WEBHOOK_SECRET_KEY || config.WEBHOOK_ALLOW_HTTP_DEVELOPMENT)) throw new Error('Production webhook secret key and HTTPS-only mode are required');
  if (config.NODE_ENV === 'production' && (!config.REDIS_URL || !config.REDIS_URL.startsWith('rediss://'))) throw new Error('REDIS_URL must use TLS in production');
  if (config.NODE_ENV === 'production' && !config.TRUSTED_PROXIES.trim()) throw new Error('TRUSTED_PROXIES is required in production');
  if (config.NODE_ENV === 'production' && config.COOKIE_SECURE === false) throw new Error('COOKIE_SECURE must not be false in production');
  if (config.NODE_ENV === 'production' && new URL(config.FRONTEND_ORIGIN).protocol !== 'https:') throw new Error('FRONTEND_ORIGIN must use HTTPS in production');
  if (config.NODE_ENV === 'production' && new URL(config.STAFF_FRONTEND_ORIGIN).protocol !== 'https:') throw new Error('STAFF_FRONTEND_ORIGIN must use HTTPS in production');
  if (config.ONBOARDING_EVIDENCE_MODE === 'sandbox_metadata' && config.DEPLOYMENT_ENVIRONMENT !== 'sandbox') throw new Error('ONBOARDING_EVIDENCE_MODE=sandbox_metadata is restricted to sandbox deployments');
  if (config.DEPLOYMENT_ENVIRONMENT === 'production' && config.PAYMENT_PROVIDER === 'sandbox') throw new Error('PAYMENT_PROVIDER=sandbox is forbidden for production payment deployment');
  // The default hosted sandbox remains on the deterministic simulator. An
  // explicit OneKhusa opt-in is also safe here because its client is pinned
  // to OneKhusa's sandbox API; production collections remain blocked below.
  if (config.DEPLOYMENT_ENVIRONMENT === 'sandbox' && !['sandbox', 'onekhusa'].includes(config.PAYMENT_PROVIDER)) throw new Error('Sandbox deployment requires PAYMENT_PROVIDER=sandbox or onekhusa.');
  if (config.NODE_ENV === 'production' && config.DEPLOYMENT_ENVIRONMENT === 'sandbox' && config.FRONTEND_ORIGIN !== 'https://giantpay.mw') throw new Error('Sandbox deployment FRONTEND_ORIGIN must be https://giantpay.mw');
  if (config.NODE_ENV === 'production' && config.DEPLOYMENT_ENVIRONMENT === 'sandbox' && config.STAFF_FRONTEND_ORIGIN !== 'https://admin.giantpay.mw') throw new Error('Sandbox deployment STAFF_FRONTEND_ORIGIN must be https://admin.giantpay.mw');
  if (config.NODE_ENV === 'production' && [config.PASSWORD_PEPPER,config.COOKIE_SECRET,config.SANDBOX_WEBHOOK_SECRET].some(value=>/^(.)\1+$/.test(value))) throw new Error('Development-only secrets are forbidden in production');
  // Flutterwave credential requirements
  if (config.PAYMENT_PROVIDER === 'flutterwave') {
    if (!config.FLW_SECRET_KEY) throw new Error('FLW_SECRET_KEY is required when PAYMENT_PROVIDER=flutterwave');
    if (!config.FLW_PUBLIC_KEY) throw new Error('FLW_PUBLIC_KEY is required when PAYMENT_PROVIDER=flutterwave');
    if (!config.FLW_SECRET_HASH) throw new Error('FLW_SECRET_HASH is required when PAYMENT_PROVIDER=flutterwave');
    if (!config.FLW_REDIRECT_BASE_URL) throw new Error('FLW_REDIRECT_BASE_URL is required when PAYMENT_PROVIDER=flutterwave');
    if (config.NODE_ENV === 'production' && !config.FLW_SECRET_KEY.startsWith('FLWSECK-')) {
      throw new Error('FLW_SECRET_KEY must be a live Flutterwave secret key in production (starts with FLWSECK-)');
    }
  }
  // OneKhusa credential requirements
  if (config.PAYMENT_PROVIDER === 'onekhusa') {
    if (!config.ONEKHUSA_API_KEY) throw new Error('ONEKHUSA_API_KEY is required when PAYMENT_PROVIDER=onekhusa');
    if (!config.ONEKHUSA_API_SECRET) throw new Error('ONEKHUSA_API_SECRET is required when PAYMENT_PROVIDER=onekhusa');
    if (!config.ONEKHUSA_ORGANISATION_ID) throw new Error('ONEKHUSA_ORGANISATION_ID is required when PAYMENT_PROVIDER=onekhusa');
    if (!config.ONEKHUSA_MERCHANT_ACCOUNT_NUMBER) throw new Error('ONEKHUSA_MERCHANT_ACCOUNT_NUMBER is required when PAYMENT_PROVIDER=onekhusa');
    if (!config.ONEKHUSA_AIRTEL_CONNECTOR_ID) throw new Error('ONEKHUSA_AIRTEL_CONNECTOR_ID is required when PAYMENT_PROVIDER=onekhusa');
    if (!config.ONEKHUSA_TNM_CONNECTOR_ID) throw new Error('ONEKHUSA_TNM_CONNECTOR_ID is required when PAYMENT_PROVIDER=onekhusa');
    if (!config.ONEKHUSA_CAPTURED_BY_EMAIL) throw new Error('ONEKHUSA_CAPTURED_BY_EMAIL is required when PAYMENT_PROVIDER=onekhusa');
    if (!config.ONEKHUSA_WEBHOOK_SECRET_SUCCESS) throw new Error('ONEKHUSA_WEBHOOK_SECRET_SUCCESS is required when PAYMENT_PROVIDER=onekhusa');
    if (!config.ONEKHUSA_WEBHOOK_SECRET_FAILED) throw new Error('ONEKHUSA_WEBHOOK_SECRET_FAILED is required when PAYMENT_PROVIDER=onekhusa');
    if (!config.ONEKHUSA_WEBHOOK_SECRET_REVERSED) throw new Error('ONEKHUSA_WEBHOOK_SECRET_REVERSED is required when PAYMENT_PROVIDER=onekhusa');
    // Production base URL and KYC are not yet confirmed — see oneKhusaProvider.ts.
    if (config.DEPLOYMENT_ENVIRONMENT === 'production') {
      throw new Error('OneKhusa production collections are disabled: base URL and credentials are not yet confirmed.');
    }
  }
  if (config.ONEKHUSA_PAYOUTS_ENABLED) {
    if (config.DEPLOYMENT_ENVIRONMENT === 'production' || config.REAL_PAYOUTS_ENABLED)
      throw new Error('OneKhusa payout execution is disabled for production deployments.');
    if (config.ONEKHUSA_PAYOUT_BASE_URL !== 'https://api.onekhusa.com/sandbox/v1')
      throw new Error('OneKhusa payout execution is restricted to the official sandbox endpoint.');
    if (!config.ONEKHUSA_API_KEY || !config.ONEKHUSA_API_SECRET || !config.ONEKHUSA_ORGANISATION_ID || !config.ONEKHUSA_MERCHANT_ACCOUNT_NUMBER)
      throw new Error('OneKhusa API credentials, organisation ID, and merchant account number are required for sandbox payouts.');
    if (!config.ONEKHUSA_PAYOUT_AUTH_LEVEL)
      throw new Error('ONEKHUSA_PAYOUT_AUTH_LEVEL must match the authorization level confirmed for the OneKhusa account.');
    if (!config.ONEKHUSA_PAYOUT_FEE_DEDUCTION_RULE)
      throw new Error('ONEKHUSA_PAYOUT_FEE_DEDUCTION_RULE must match the provider account rule (CC or CM).');
    if (!config.ONEKHUSA_PAYOUT_MAX_AMOUNT_MINOR || !config.ONEKHUSA_PAYOUT_DAILY_LIMIT_MINOR)
      throw new Error('OneKhusa payout transaction and daily limits must be explicitly configured.');
    if (config.PAYOUT_MERCHANT_FEE_BPS === undefined || config.PAYOUT_MERCHANT_FEE_FIXED_MINOR === undefined)
      throw new Error('Merchant payout fee basis points and fixed amount must be explicitly configured, including an explicit zero when waived.');
    if (!config.PAYOUT_BENEFICIARY_ENCRYPTION_KEY || config.PAYOUT_BENEFICIARY_ENCRYPTION_KEY.length < 32)
      throw new Error('PAYOUT_BENEFICIARY_ENCRYPTION_KEY must contain at least 32 characters.');
    if (!config.ONEKHUSA_PAYOUT_WEBHOOK_SECRET_SUCCESS || !config.ONEKHUSA_PAYOUT_WEBHOOK_SECRET_FAILED || !config.ONEKHUSA_PAYOUT_WEBHOOK_SECRET_REVERSED)
      throw new Error('All three OneKhusa payout webhook event secrets are required.');
    let connectors: unknown;
    try { connectors = JSON.parse(config.ONEKHUSA_PAYOUT_CONNECTORS_JSON); }
    catch { throw new Error('ONEKHUSA_PAYOUT_CONNECTORS_JSON must be valid JSON.'); }
    if (!Array.isArray(connectors) || connectors.length === 0) throw new Error('At least one confirmed OneKhusa payout connector is required.');
    const valid = connectors.every((item: any) => item && Number.isSafeInteger(item.id) && item.id > 0 &&
      typeof item.label === 'string' && item.label.trim().length > 0 && item.label.length <= 80 &&
      ['MOBILE_MONEY','BANK'].includes(item.type));
    if (!valid || new Set(connectors.map((item: any) => item.id)).size !== connectors.length)
      throw new Error('OneKhusa payout connectors require unique numeric IDs, labels, and MOBILE_MONEY or BANK types.');
  }
  if (config.ONEKHUSA_PAYOUT_RECOVERY_ENABLED && !config.ONEKHUSA_PAYOUTS_ENABLED)
    throw new Error('OneKhusa payout recovery requires sandbox payout configuration to be enabled.');
  if (config.ONEKHUSA_PAYOUT_RECOVERY_ENABLED && (config.NODE_ENV === 'production' || config.DEPLOYMENT_ENVIRONMENT === 'production' || config.REAL_PAYOUTS_ENABLED))
    throw new Error('Automated OneKhusa payout recovery is restricted to the sandbox.');
  if (config.EXTERNAL_DELIVERY_ENABLED) {
    if (config.NODE_ENV === 'test') throw new Error('External delivery is forbidden during automated tests');
    if (config.EMAIL_PROVIDER !== 'smtp') throw new Error('EMAIL_PROVIDER=smtp is required when external delivery is enabled');
    if (!config.SMTP_HOST || !config.SMTP_USER || !config.SMTP_PASSWORD || !config.SMTP_FROM) throw new Error('Complete SMTP configuration is required when external delivery is enabled');
    if (!config.SMTP_SECURE) throw new Error('SMTP_SECURE=true is required for external delivery');
    const sender = config.SMTP_FROM.match(/<([^<>]+)>$/)?.[1] ?? config.SMTP_FROM;
    if (!/^[^@\s]+@giantpay\.mw$/i.test(sender.trim())) throw new Error('SMTP_FROM must use an approved @giantpay.mw sender address');
  }
  return config;
}
