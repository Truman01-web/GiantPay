import { defineConfig } from '@playwright/test';

if (!process.env.TEST_DATABASE_URL || !process.env.TEST_REDIS_URL)
  throw new Error('Disposable PostgreSQL and Redis are required for password-reset browser acceptance.');

export default defineConfig({
  testDir: './browser-acceptance',
  testMatch: 'password-reset.spec.ts',
  globalSetup: './scripts/playwrightPasswordResetSetup.mjs',
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4191',
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
    trace: 'retain-on-failure',
  },
});
