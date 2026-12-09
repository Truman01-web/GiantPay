import { resolve } from 'node:path';
import { startPlaywrightServices } from './playwrightServices.mjs';

export default function setup() {
  return startPlaywrightServices([{
    name: 'API-status Vite fixture',
    args: [resolve('node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '4218', '--strictPort'],
    env: {
      VITE_API_URL: 'http://127.0.0.1:4219',
      VITE_APP_ENV: 'test',
      VITE_USE_MOCK_API: 'false',
    },
    url: 'http://127.0.0.1:4218',
  }]);
}
