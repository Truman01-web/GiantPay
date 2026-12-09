import { resolve } from 'node:path';
import { runNode, startPlaywrightServices } from './playwrightServices.mjs';

const vite = resolve('node_modules/vite/bin/vite.js');
const mockWorker = resolve('node_modules/msw/cli/index.js');
const workerFile = resolve('public/mockServiceWorker.js');
const e2eEnv = {
  ...process.env,
  VITE_API_URL: 'http://127.0.0.1:4000',
  VITE_APP_ENV: 'e2e',
  VITE_USE_MOCK_API: 'true',
};

export default async function setup() {
  const { existsSync } = await import('node:fs');
  if (!existsSync(workerFile)) await runNode(mockWorker, ['init', 'public', '--save']);
  await runNode(vite, ['build', '--mode', 'e2e'], { env: e2eEnv });
  return startPlaywrightServices([{
    name: 'Mock-backed E2E preview',
    args: [vite, 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'],
    env: e2eEnv,
    url: 'http://127.0.0.1:4173',
  }]);
}
