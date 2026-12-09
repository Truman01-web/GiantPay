import { defineConfig } from '@playwright/test';

if (!process.env.TEST_DATABASE_URL || !process.env.TEST_REDIS_URL)
  throw new Error('Disposable PostgreSQL and Redis are required for local sandbox acceptance.');

export default defineConfig({
  testDir: './e2e',
  testMatch: 'local-sandbox.spec.ts',
  globalSetup: './scripts/playwrightLocalSandboxSetup.mjs',
  reporter: 'list',
  workers: 1,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:4189',
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: 'retain-on-failure',
  },
  timeout: 180_000,
});
