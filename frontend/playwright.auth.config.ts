import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import base from './playwright.config';

const frontend = fileURLToPath(new URL('.', import.meta.url));
const python = process.env.PYTHON || fileURLToPath(new URL(process.platform === 'win32'
  ? '../.venv/Scripts/python.exe' : '../.venv/bin/python', import.meta.url));

export default defineConfig({
  ...base,
  testDir: './tests/v3/auth-browser',
  reporter: [['list'], ['html', { outputFolder: 'docs/test-results/auth-report', open: 'never' }]],
  outputDir: 'docs/test-results/auth-artifacts',
  use: { ...base.use, baseURL: 'http://127.0.0.1:4180' },
  webServer: [
    { command: `"${python}" -X utf8 tests/v3/serve-backend.py`, cwd: frontend,
      url: 'http://127.0.0.1:4181/api/healthz', reuseExistingServer: false,
      env: { PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', AWS_EC2_METADATA_DISABLED: 'true' } },
    { command: `"${process.execPath}" node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4180 --strictPort`,
      cwd: frontend, url: 'http://127.0.0.1:4180', reuseExistingServer: false,
      env: { MARU_API_PROXY_TARGET: 'http://127.0.0.1:4181' } },
  ],
});
