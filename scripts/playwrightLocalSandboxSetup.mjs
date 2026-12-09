import { resolve } from 'node:path';
import { startPlaywrightServices } from './playwrightServices.mjs';

if (!process.env.TEST_DATABASE_URL || !process.env.TEST_REDIS_URL)
  throw new Error('Disposable PostgreSQL and Redis are required for local sandbox acceptance.');

export default function setup() {
  return startPlaywrightServices([
    {
      name: 'Disposable local-sandbox API',
      args: [resolve('server/node_modules/tsx/dist/cli.mjs'), 'test/browserAcceptanceServer.ts'],
      cwd: resolve('server'),
      env: {
        TEST_API_PORT: '4018',
        TEST_FRONTEND_ORIGIN: 'http://127.0.0.1:4189',
        TEST_STAFF_FRONTEND_ORIGIN: 'http://127.0.0.1:4192',
      },
      url: 'http://127.0.0.1:4018/v1/health/live',
    },
    {
      name: 'Local-sandbox merchant frontend',
      args: [resolve('node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '4189', '--strictPort'],
      env: {
        VITE_API_URL: 'http://127.0.0.1:4018',
        VITE_USE_MOCK_API: 'false',
        VITE_APP_ENV: 'test',
        VITE_PORTAL_CONTEXT: 'merchant',
      },
      url: 'http://127.0.0.1:4189',
    },
  ]);
}
