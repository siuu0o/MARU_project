import { defineConfig } from '@playwright/test';
import base from './playwright.auth.config';

const servers = Array.isArray(base.webServer) ? base.webServer : base.webServer ? [base.webServer] : [];

export default defineConfig({
  ...base,
  testDir: './tests/v3/integration-browser',
  timeout: 90000,
  use: { ...base.use, actionTimeout: 15000 },
  reporter: [['list'], ['html', { outputFolder: 'docs/test-results/day10-report', open: 'never' }]],
  outputDir: 'docs/test-results/day10-artifacts',
  webServer: servers.map(server => ({
    ...server,
    env: { ...server.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', AWS_EC2_METADATA_DISABLED: 'true',
      MARU_TEST_STORAGE: 'local', MARU_API_PROXY_TARGET: `http://127.0.0.1:${Number(process.env.MARU_TEST_API_PORT || 4181)}` },
  })),
});
