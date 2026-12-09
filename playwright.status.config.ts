import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: 'api-status.spec.ts',
  globalSetup: './scripts/playwrightStatusSetup.mjs',
  reporter: 'list',
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:4218', browserName: 'chromium' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['iPhone 14'], defaultBrowserType: 'chromium' } },
  ],
});
