import { defineConfig } from '@playwright/test';

if (!process.env.TEST_DATABASE_URL || !process.env.TEST_REDIS_URL)
  throw new Error('Disposable PostgreSQL and Redis are required for API browser acceptance.');

export default defineConfig({
  testDir: './browser-acceptance',
  testIgnore: 'password-reset.spec.ts',
  globalSetup: './scripts/playwrightApiAcceptanceSetup.mjs',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: 'list',
  outputDir: 'test-results/api-acceptance',
  use: {
    baseURL: 'http://127.0.0.1:4187',
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
    trace: 'retain-on-failure',
  },
});
