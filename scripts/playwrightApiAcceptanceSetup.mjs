import { resolve } from 'node:path';
import { startPlaywrightServices } from './playwrightServices.mjs';

if (!process.env.TEST_DATABASE_URL || !process.env.TEST_REDIS_URL)
  throw new Error('Disposable PostgreSQL and Redis are required for API browser acceptance.');

export default function setup() {
  return startPlaywrightServices([
    {
      name: 'Disposable API acceptance backend',
      args: [resolve('server/node_modules/tsx/dist/cli.mjs'), 'test/browserAcceptanceServer.ts'],
      cwd: resolve('server'),
      env: {
        TEST_API_PORT: '4017',
        TEST_FRONTEND_ORIGIN: 'http://127.0.0.1:4187',
        TEST_STAFF_FRONTEND_ORIGIN: 'http://127.0.0.1:4188',
      },
      url: 'http://127.0.0.1:4017/v1/health/live',
    },
    {
      name: 'Merchant API acceptance frontend',
      args: [resolve('node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '4187', '--strictPort'],
      env: {
        VITE_API_URL: 'http://127.0.0.1:4017',
        VITE_USE_MOCK_API: 'false',
        VITE_APP_ENV: 'test',
        VITE_PORTAL_CONTEXT: 'merchant',
      },
      url: 'http://127.0.0.1:4187',
    },
    {
      name: 'Staff API acceptance frontend',
      args: [resolve('node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '4188', '--strictPort'],
      env: {
        VITE_API_URL: 'http://127.0.0.1:4017',
        VITE_USE_MOCK_API: 'false',
        VITE_APP_ENV: 'test',
        VITE_PORTAL_CONTEXT: 'staff',
      },
      url: 'http://127.0.0.1:4188',
    },
  ]);
}
