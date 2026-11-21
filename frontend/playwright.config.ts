import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  testDir: './tests/v3/browser', timeout: 45000, fullyParallel: false, workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'docs/test-results/playwright-report', open: 'never' }]],
  outputDir: 'docs/test-results/browser-artifacts',
  use: { baseURL: 'http://127.0.0.1:4178', viewport: { width: 1440, height: 1000 }, channel: process.env.MARU_BROWSER_CHANNEL || 'msedge', headless: true,
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: { command: `"${process.execPath}" node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4178 --strictPort`, url: 'http://127.0.0.1:4178', reuseExistingServer: false, cwd: fileURLToPath(new URL('.', import.meta.url)) },
});
