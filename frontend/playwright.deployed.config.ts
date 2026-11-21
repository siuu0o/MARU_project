import { defineConfig } from '@playwright/test';
import base from './playwright.config';

const target = process.env.MARU_DEPLOYED_BASE_URL;
if (!target) throw new Error('B가 배포한 HTTPS 주소를 MARU_DEPLOYED_BASE_URL로 지정하세요.');
const url = new URL(target);
if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
  throw new Error('MARU_DEPLOYED_BASE_URL은 계정 정보·경로·query가 없는 HTTPS origin이어야 합니다.');
}

export default defineConfig({
  ...base,
  testDir: './tests/v3/deployed-browser',
  webServer: undefined,
  reporter: [['list'], ['html', { outputFolder: 'docs/test-results/deployed-report', open: 'never' }]],
  outputDir: 'docs/test-results/deployed-artifacts',
  use: { ...base.use, baseURL: url.origin, ignoreHTTPSErrors: false, actionTimeout: 15000 },
});
