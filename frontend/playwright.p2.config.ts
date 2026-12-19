import { defineConfig } from '@playwright/test';
import base from './playwright.p1.config';
export default defineConfig({ ...base, testDir: './tests/v3/p2-server-browser', timeout: 180000,
  reporter: [['list'], ['html', { outputFolder: 'docs/test-results/p2-server-report', open: 'never' }]],
  outputDir: 'docs/test-results/p2-server-artifacts' });
