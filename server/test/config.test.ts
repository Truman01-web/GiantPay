import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { qrCheckoutUrl } from '../src/payments/qrCheckoutUrl.js';

const base = {
  DATABASE_URL: 'postgres://localhost/test',
  PASSWORD_PEPPER: 'p'.repeat(32),
  COOKIE_SECRET: 'c'.repeat(32),
  FRONTEND_ORIGIN: 'http://127.0.0.1:5173',
  PAYMENT_PROVIDER: 'sandbox',
  SANDBOX_WEBHOOK_SECRET: 'w'.repeat(32),
};
const productionBase={...base,DATABASE_URL:'postgres://database.invalid/giantpay?sslmode=verify-full',STAFF_FRONTEND_ORIGIN:'https://admin.giantpay.mw'};

describe('configuration safety', () => {
  it('allows sandbox in development', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'development' })).toMatchObject({ PAYMENT_PROVIDER: 'sandbox' });
  });

  it('allows an explicit OneKhusa sandbox collection provider but keeps production collections disabled', () => {
    const oneKhusaSandbox = {
      ...productionBase,
      NODE_ENV: 'production',
      DEPLOYMENT_ENVIRONMENT: 'sandbox',
      FRONTEND_ORIGIN: 'https://giantpay.mw',
      STAFF_FRONTEND_ORIGIN: 'https://admin.giantpay.mw',
      REDIS_URL: 'rediss://cache.invalid',
      TRUSTED_PROXIES: '10.0.0.1',
      COOKIE_SECURE: 'true',
      WEBHOOK_SECRET_KEY: 'webhook-signing-key-not-repeated-123456',
      PASSWORD_PEPPER: 'production-pepper-not-repeated-123456789',
      COOKIE_SECRET: 'production-cookie-not-repeated-123456789',
      SANDBOX_WEBHOOK_SECRET: 'sandbox-webhook-not-repeated-123456789',
      PAYMENT_PROVIDER: 'onekhusa',
      ONEKHUSA_API_KEY: 'sandbox-api-key',
      ONEKHUSA_API_SECRET: 'sandbox-api-secret',
      ONEKHUSA_ORGANISATION_ID: 'sandbox-org',
      ONEKHUSA_MERCHANT_ACCOUNT_NUMBER: '12345678',
      ONEKHUSA_AIRTEL_CONNECTOR_ID: '112400',
      ONEKHUSA_TNM_CONNECTOR_ID: '112500',
      ONEKHUSA_CAPTURED_BY_EMAIL: 'sandbox@example.invalid',
      ONEKHUSA_WEBHOOK_SECRET_SUCCESS: 'success-webhook-not-repeated-123456',
      ONEKHUSA_WEBHOOK_SECRET_FAILED: 'failed-webhook-not-repeated-1234567',
      ONEKHUSA_WEBHOOK_SECRET_REVERSED: 'reversed-webhook-not-repeated-12345',
    };

    expect(loadConfig(oneKhusaSandbox)).toMatchObject({
      DEPLOYMENT_ENVIRONMENT: 'sandbox',
      PAYMENT_PROVIDER: 'onekhusa',
      ONEKHUSA_PAYOUTS_ENABLED: false,
      REAL_PAYOUTS_ENABLED: false,
    });
    expect(() => loadConfig({ ...oneKhusaSandbox, DEPLOYMENT_ENVIRONMENT: 'production' })).toThrow(/production collections are disabled/i);
  });

  it('keeps OneKhusa payouts disabled by default and refuses production enablement', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'development' }).ONEKHUSA_PAYOUTS_ENABLED).toBe(false);
    expect(loadConfig({ ...base, NODE_ENV: 'development' }).ONEKHUSA_PAYOUT_RECOVERY_ENABLED).toBe(false);
    expect(() => loadConfig({ ...productionBase, NODE_ENV: 'production', WEBHOOK_SECRET_KEY: 'k'.repeat(32), REDIS_URL: 'rediss://cache.invalid', TRUSTED_PROXIES: '10.0.0.1', FRONTEND_ORIGIN: 'https://app.invalid', COOKIE_SECURE: 'true', ONEKHUSA_PAYOUTS_ENABLED: 'true' })).toThrow(/production/i);
    expect(()=>loadConfig({...base,ONEKHUSA_PAYOUT_RECOVERY_ENABLED:'true'})).toThrow(/requires sandbox payout configuration/i);
  });

  it('requires an explicit merchant payout tariff before sandbox payout execution can be enabled',()=>{
    const payout={...base,ONEKHUSA_PAYOUTS_ENABLED:'true',ONEKHUSA_API_KEY:'sandbox-key',ONEKHUSA_API_SECRET:'sandbox-secret',ONEKHUSA_ORGANISATION_ID:'sandbox-org',ONEKHUSA_MERCHANT_ACCOUNT_NUMBER:'12345678',ONEKHUSA_PAYOUT_AUTH_LEVEL:'2',ONEKHUSA_PAYOUT_FEE_DEDUCTION_RULE:'CM',ONEKHUSA_PAYOUT_CONNECTORS_JSON:'[{"id":123,"label":"Sandbox wallet","type":"MOBILE_MONEY"}]',ONEKHUSA_PAYOUT_MAX_AMOUNT_MINOR:'1000000',ONEKHUSA_PAYOUT_DAILY_LIMIT_MINOR:'5000000',PAYOUT_BENEFICIARY_ENCRYPTION_KEY:'e'.repeat(32),ONEKHUSA_PAYOUT_WEBHOOK_SECRET_SUCCESS:'s'.repeat(32),ONEKHUSA_PAYOUT_WEBHOOK_SECRET_FAILED:'f'.repeat(32),ONEKHUSA_PAYOUT_WEBHOOK_SECRET_REVERSED:'r'.repeat(32)};
    expect(()=>loadConfig({...payout,ONEKHUSA_PAYOUT_FEE_DEDUCTION_RULE:undefined})).toThrow(/FEE_DEDUCTION_RULE/i);
    expect(()=>loadConfig(payout)).toThrow(/merchant payout fee/i);
    expect(loadConfig({...payout,PAYOUT_MERCHANT_FEE_BPS:'0',PAYOUT_MERCHANT_FEE_FIXED_MINOR:'0'})).toMatchObject({ONEKHUSA_PAYOUTS_ENABLED:true,PAYOUT_MERCHANT_FEE_BPS:0,PAYOUT_MERCHANT_FEE_FIXED_MINOR:0,REAL_PAYOUTS_ENABLED:false});
    expect(loadConfig({...payout,ONEKHUSA_PAYOUT_AUTH_LEVEL:'1',PAYOUT_MERCHANT_FEE_BPS:'0',PAYOUT_MERCHANT_FEE_FIXED_MINOR:'0'}).ONEKHUSA_PAYOUT_AUTH_LEVEL).toBe(1);
    expect(loadConfig({...payout,ONEKHUSA_PAYOUT_AUTH_LEVEL:'3',PAYOUT_MERCHANT_FEE_BPS:'0',PAYOUT_MERCHANT_FEE_FIXED_MINOR:'0'}).ONEKHUSA_PAYOUT_AUTH_LEVEL).toBe(3);
    for (const invalidLevel of ['4','6']) expect(() => loadConfig({...payout,ONEKHUSA_PAYOUT_AUTH_LEVEL:invalidLevel})).toThrow();
    expect(loadConfig({
      ...payout,
      NODE_ENV:'production',
      DEPLOYMENT_ENVIRONMENT:'sandbox',
      DATABASE_URL:'postgres://database.invalid/giantpay?sslmode=verify-full',
      REDIS_URL:'rediss://cache.invalid',
      FRONTEND_ORIGIN:'https://giantpay.mw',
      STAFF_FRONTEND_ORIGIN:'https://admin.giantpay.mw',
      TRUSTED_PROXIES:'10.0.0.1',
      COOKIE_SECURE:'true',
      WEBHOOK_SECRET_KEY:'webhook-key-not-repeated-123456789',
      PASSWORD_PEPPER:'production-pepper-not-repeated-123456789',
      COOKIE_SECRET:'production-cookie-not-repeated-123456789',
      SANDBOX_WEBHOOK_SECRET:'sandbox-webhook-not-repeated-123456789',
      PAYOUT_MERCHANT_FEE_BPS:'0',
      PAYOUT_MERCHANT_FEE_FIXED_MINOR:'0',
    })).toMatchObject({DEPLOYMENT_ENVIRONMENT:'sandbox',ONEKHUSA_PAYOUTS_ENABLED:true,ONEKHUSA_PAYOUT_BASE_URL:'https://api.onekhusa.com/sandbox/v1',REAL_PAYOUTS_ENABLED:false});
  });

  it('fails closed to secure binary evidence and allows explicit sandbox metadata mode only in sandbox', () => {
    expect(loadConfig({ ...base, FRONTEND_ORIGIN: 'https://checkout.example.test', NODE_ENV: 'test', DEPLOYMENT_ENVIRONMENT: 'sandbox' })).toMatchObject({ ONBOARDING_EVIDENCE_MODE: 'secure_binary' });
    expect(loadConfig({ ...base, FRONTEND_ORIGIN: 'https://checkout.example.test', NODE_ENV: 'test', DEPLOYMENT_ENVIRONMENT: 'sandbox', ONBOARDING_EVIDENCE_MODE: 'sandbox_metadata' })).toMatchObject({ ONBOARDING_EVIDENCE_MODE: 'sandbox_metadata' });
    expect(loadConfig({ ...base, FRONTEND_ORIGIN: 'https://checkout.example.test', NODE_ENV: 'test', DEPLOYMENT_ENVIRONMENT: 'sandbox', ONBOARDING_EVIDENCE_MODE: 'secure_binary' })).toMatchObject({ ONBOARDING_EVIDENCE_MODE: 'secure_binary' });
    expect(() => loadConfig({ ...base, NODE_ENV: 'test', DEPLOYMENT_ENVIRONMENT: 'local', ONBOARDING_EVIDENCE_MODE: 'sandbox_metadata' })).toThrow(/restricted to sandbox/i);
    expect(() => loadConfig({ ...base, FRONTEND_ORIGIN: 'https://checkout.example.test', NODE_ENV: 'test', DEPLOYMENT_ENVIRONMENT: 'production', ONBOARDING_EVIDENCE_MODE: 'sandbox_metadata' })).toThrow(/restricted to sandbox/i);
  });

  it('validates public checkout origins', () => {
    expect(loadConfig({ ...base, FRONTEND_ORIGIN: 'https://checkout.example.test/' }).FRONTEND_ORIGIN).toBe('https://checkout.example.test');
    expect(qrCheckoutUrl(loadConfig({ ...base, FRONTEND_ORIGIN: 'https://checkout.example.test/' }).FRONTEND_ORIGIN, 'opaque_token')).toBe('https://checkout.example.test/checkout/qr/opaque_token');
    for (const origin of ['http://example.test', 'https://user@example.test', 'https://example.test/path', 'https://example.test/?x=1', 'https://example.test/#x', 'ftp://example.test']) {
      expect(() => loadConfig({ ...base, FRONTEND_ORIGIN: origin })).toThrow();
    }
    expect(() => loadConfig({ ...base, DEPLOYMENT_ENVIRONMENT: 'sandbox' })).toThrow(/HTTPS/);
  });

  it('blocks sandbox in production', () => {
    expect(() => loadConfig({ ...productionBase, NODE_ENV: 'production', WEBHOOK_SECRET_KEY:'k'.repeat(32), REDIS_URL:'rediss://cache.invalid', TRUSTED_PROXIES:'10.0.0.1', FRONTEND_ORIGIN:'https://app.invalid', COOKIE_SECURE:'true' })).toThrow(/forbidden/i);
  });

  it('fails closed for unsafe production and external-provider configuration', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', WEBHOOK_SECRET_KEY:'k'.repeat(32), REDIS_URL:'rediss://cache.invalid', TRUSTED_PROXIES:'10.0.0.1', FRONTEND_ORIGIN:'https://app.invalid', COOKIE_SECURE:'true' })).toThrow(/DATABASE_URL.*TLS/);
    expect(() => loadConfig({ ...productionBase, NODE_ENV: 'production', WEBHOOK_SECRET_KEY:'k'.repeat(32), REDIS_URL:'redis://cache.invalid', TRUSTED_PROXIES:'10.0.0.1', FRONTEND_ORIGIN:'https://app.invalid', COOKIE_SECURE:'true' })).toThrow(/TLS/);
    expect(() => loadConfig({ ...productionBase, NODE_ENV: 'production', WEBHOOK_SECRET_KEY:'k'.repeat(32), REDIS_URL:'rediss://cache.invalid', TRUSTED_PROXIES:'10.0.0.1', FRONTEND_ORIGIN:'http://app.invalid', COOKIE_SECURE:'true' })).toThrow(/HTTPS/);
    expect(() => loadConfig({ ...productionBase, NODE_ENV: 'production', WEBHOOK_SECRET_KEY:'k'.repeat(32), REDIS_URL:'rediss://cache.invalid', TRUSTED_PROXIES:'10.0.0.1', FRONTEND_ORIGIN:'https://app.invalid', COOKIE_SECURE:'false' })).toThrow(/COOKIE_SECURE/);
    expect(() => loadConfig({ ...base, NODE_ENV: 'test', EXTERNAL_DELIVERY_ENABLED:'true' })).toThrow();
    expect(() => loadConfig({ ...base, NODE_ENV: 'test', REAL_PAYOUTS_ENABLED:'true' })).toThrow();
  });

  it('accepts complete TLS SMTP configuration outside tests and rejects incomplete settings', () => {
    const smtp = {
      ...base,
      NODE_ENV: 'development',
      EXTERNAL_DELIVERY_ENABLED: 'true',
      EMAIL_PROVIDER: 'smtp',
      SMTP_HOST: 'smtp.example.invalid',
      SMTP_PORT: '465',
      SMTP_SECURE: 'true',
      SMTP_USER: 'no-reply@giantpay.mw',
      SMTP_PASSWORD: 'protected-secret',
      SMTP_FROM: 'GiantPay <no-reply@giantpay.mw>',
    };
    expect(loadConfig(smtp)).toMatchObject({ EXTERNAL_DELIVERY_ENABLED: true, EMAIL_PROVIDER: 'smtp' });
    expect(() => loadConfig({ ...smtp, SMTP_PASSWORD: undefined })).toThrow(/complete SMTP/i);
    expect(() => loadConfig({ ...smtp, SMTP_SECURE: 'false' })).toThrow(/SMTP_SECURE/i);
    expect(() => loadConfig({ ...smtp, SMTP_FROM: 'Other <sender@example.invalid>' })).toThrow(/approved/i);
  });

  it('accepts explicit sandbox production SMTP configuration while retaining production safeguards', () => {
    expect(loadConfig({
      ...productionBase,
      NODE_ENV: 'production',
      DEPLOYMENT_ENVIRONMENT: 'sandbox',
      FRONTEND_ORIGIN: 'https://giantpay.mw',
      STAFF_FRONTEND_ORIGIN: 'https://admin.giantpay.mw',
      REDIS_URL: 'rediss://cache.invalid',
      TRUSTED_PROXIES: '10.0.0.1',
      COOKIE_SECURE: 'true',
      WEBHOOK_SECRET_KEY: 'k'.repeat(32),
      PASSWORD_PEPPER: 'pepper-value-not-repeated-1234567890',
      COOKIE_SECRET: 'cookie-value-not-repeated-1234567890',
      SANDBOX_WEBHOOK_SECRET: 'webhook-value-not-repeated-123456789',
      EXTERNAL_DELIVERY_ENABLED: 'true',
      EMAIL_PROVIDER: 'smtp',
      SMTP_HOST: 'smtp.example.invalid',
      SMTP_SECURE: 'true',
      SMTP_USER: 'no-reply@giantpay.mw',
      SMTP_PASSWORD: 'protected-secret',
      SMTP_FROM: 'GiantPay <no-reply@giantpay.mw>',
    })).toMatchObject({ NODE_ENV: 'production', EXTERNAL_DELIVERY_ENABLED: true });
  });
});
