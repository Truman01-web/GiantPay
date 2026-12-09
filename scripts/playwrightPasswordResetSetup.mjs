import { resolve } from 'node:path';
import { startPlaywrightServices } from './playwrightServices.mjs';

if (!process.env.TEST_DATABASE_URL || !process.env.TEST_REDIS_URL)
  throw new Error('Disposable PostgreSQL and Redis are required for password-reset browser acceptance.');

export default function setup() {
  return startPlaywrightServices([
    {
      name: 'Disposable password-reset API and test mailbox',
      args: [resolve('server/node_modules/tsx/dist/cli.mjs'), 'test/passwordResetAcceptanceServer.ts'],
      cwd: resolve('server'),
      env: {
        TEST_API_PORT: '4021',
        TEST_FRONTEND_ORIGIN: 'http://127.0.0.1:4191',
      },
      url: 'http://127.0.0.1:4021/v1/health/live',
    },
    {
      name: 'Password-reset browser frontend',
      args: [resolve('node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '4191', '--strictPort'],
      env: {
        VITE_API_URL: 'http://127.0.0.1:4021',
        VITE_USE_MOCK_API: 'false',
        VITE_APP_ENV: 'test',
        VITE_PORTAL_CONTEXT: 'merchant',
      },
      url: 'http://127.0.0.1:4191',
    },
  ]);
}
