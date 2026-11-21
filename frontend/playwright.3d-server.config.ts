import { defineConfig } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import base from './playwright.config';

const frontend = fileURLToPath(new URL('.', import.meta.url));
const python = process.env.PYTHON || fileURLToPath(new URL(process.platform === 'win32'
  ? '../.venv/Scripts/python.exe' : '../.venv/bin/python', import.meta.url));
const git = (...args: string[]) => execFileSync('git', args, { cwd: frontend, encoding: 'utf8' }).trim();
process.env.MARU_3D_SOURCE = JSON.stringify({
  branch: git('branch', '--show-current'), head: git('rev-parse', 'HEAD'),
  backendReference: git('rev-parse', 'origin/feature/b-day8-integration'),
  frontendTree: git('rev-parse', 'HEAD:frontend/src'), backendTree: git('rev-parse', 'HEAD:backend/app'),
  sourceChanges: git('status', '--porcelain', '--', 'src', '../backend/app'),
});

export default defineConfig({
  ...base,
  testDir: './tests/v3/3d-server-browser', timeout: 90000,
  reporter: [['list'], ['html', { outputFolder: 'docs/test-results/day8-3d-report', open: 'never' }]],
  outputDir: 'docs/test-results/day8-3d-artifacts',
  use: { ...base.use, baseURL: 'http://127.0.0.1:4190', actionTimeout: 15000 },
  webServer: [
    { command: `"${python}" -X utf8 tests/v3/serve-3d-backend.py`, cwd: frontend,
      url: 'http://127.0.0.1:4191/api/healthz', reuseExistingServer: false,
      env: { PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', AWS_EC2_METADATA_DISABLED: 'true' } },
    { command: `"${process.execPath}" node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4190 --strictPort`,
      cwd: frontend, url: 'http://127.0.0.1:4190', reuseExistingServer: false,
      env: { MARU_API_PROXY_TARGET: 'http://127.0.0.1:4191' } },
  ],
});
