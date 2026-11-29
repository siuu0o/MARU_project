import { defineConfig } from '@playwright/test';
import base from './playwright.integration.config';
const servers = Array.isArray(base.webServer) ? base.webServer : base.webServer ? [base.webServer] : [];
export default defineConfig({
  ...base, testDir: './tests/v3/p1-server-browser', timeout: 180000,
  reporter: [['list'], ['html', { outputFolder: 'docs/test-results/p1-report', open: 'never' }]],
  outputDir: 'docs/test-results/p1-artifacts',
  webServer: servers.map(server => ({ ...server, env: { ...server.env, MARU_TEST_WORKER: '1' } })),
});
