import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import base from './playwright.auth.config';

const state = fileURLToPath(new URL('./docs/test-results/day8-2d-runtime/state.json', import.meta.url));
process.env.MARU_2D_TEST_STATE = state;
const servers = Array.isArray(base.webServer) ? base.webServer : base.webServer ? [base.webServer] : [];

export default defineConfig({
  ...base,
  testDir: './tests/v3/2d-server-browser',
  timeout: 60000,
  reporter: [['list'], ['html', { outputFolder: 'docs/test-results/day8-2d-report', open: 'never' }]],
  outputDir: 'docs/test-results/day8-2d-artifacts',
  use: { ...base.use, channel: process.env.MARU_BROWSER_CHANNEL || 'msedge', actionTimeout: 15000 },
  webServer: servers.map(server => ({
    ...server,
    command: server.command.replace('tests/v3/serve-backend.py', 'tests/v3/serve-2d-backend.py'),
    env: { ...server.env, MARU_2D_TEST_STATE: state },
  })),
});
