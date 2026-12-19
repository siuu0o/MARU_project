import { test, expect } from '@playwright/test';
import { FixtureServer } from './mock';

test('A/B heatmaps use one color maximum even when each layout has a different peak', async ({ page }) => {
  const server = new FixtureServer(), second = structuredClone(server.scenes['lay-A']);
  second.layout = { ...second.layout, id: 'lay-B', name: 'B안' }; server.scenes['lay-B'] = second;
  await server.attach(page);
  const a = { rows: 2, cols: 2, cellSizeM: .5, counts: [1, 10, 0, 0] }, b = { ...a, counts: [1, 2, 0, 0] };
  const url = (data: unknown) => `data:application/json,${encodeURIComponent(JSON.stringify(data))}`;
  await page.route('**/api/simulations/common-scale', route => route.fulfill({ json: { runId: 'common-scale', status: 'completed', progress: 1 } }));
  await page.route('**/api/simulations/common-scale/results', route => route.fulfill({ json: { runId: 'common-scale', engineVersion: 'test-engine', layouts: [a, b].map((map, index) => ({
    layoutId: index ? 'lay-B' : 'lay-A', metrics: { meanTravelDistanceM: index ? 8 : 12, 'visitRate_art-1': .5, 'meanStaySec_art-1': 10 }, heatmapUrl: url(map), pathUrl: url({ repeatPaths: [] }),
  })) } }));
  await page.route('**/observations/compare?*', route => route.fulfill({ json: { layoutId: 'lay-A', sessionCount: 0,
    observed: { heatmap: a, heatmapShare: [0, 0, 0, 0] }, simulated: { heatmap: a, heatmapShare: [1 / 11, 10 / 11, 0, 0], visitorCount: 100 }, limitations: '온라인 관측과 예측 표본은 다릅니다.',
  } }));
  await page.goto('/exhibitions/ex-1/analysis?run=common-scale');
  // Conclusion first (only the metrics the server sent), artwork pivot next, raw maps under 자세한 정보.
  const conclusion = page.getByRole('region', { name: '비교 결론' });
  await expect(conclusion.getByRole('heading', { level: 3 })).toHaveText('B안이 더 나아요');
  await expect(conclusion.locator('.v3-badge')).toHaveText(['B안이 4.0m 짧음']);
  await expect(page.getByRole('region', { name: '작품별 방문율 비교' }).locator('tbody tr')).toHaveText([/50\.0% → 50\.0%.*비슷함/]);
  await expect(page.locator('.v3-observations')).not.toHaveAttribute('open', '');
  await expect(page.locator('.v3-observations summary')).toContainText('아직 동의한 관람 기록이 없어요');
  await expect(page.locator('.v3-observations canvas')).toHaveCount(0);
  await page.locator('.v3-analysis-details > summary').click();
  const cards = page.locator('.v3-result-card'); await expect(cards).toHaveCount(2);
  // Analysis hides the first-3-arrivals path overlays; the raw path JSON link stays.
  await expect(cards.getByRole('checkbox')).toHaveCount(0);
  await expect(cards.getByRole('link', { name: '경로 JSON' })).toHaveCount(2);
  await expect(cards.locator('figcaption')).toContainText(['진함 10.000', '진함 10.000']);
  await expect.poll(async () => {
    const colors = await cards.locator('canvas').evaluateAll(elements => elements.map(element => [...(element as HTMLCanvasElement).getContext('2d')!.getImageData(5, 5, 1, 1).data]));
    return colors.length === 2 && JSON.stringify(colors[0]) === JSON.stringify(colors[1]);
  }).toBe(true);
  await expect(page.getByRole('heading', { name: '작품별 예측 관람 전체 표' })).toBeVisible();
  await expect(page.locator('.v3-analysis-details .v3-artwork-metrics table')).toContainText('50.00 %');
});

test('three-way comparison refuses to display results when a layout changes between submissions', async ({ page }) => {
  const server = new FixtureServer();
  for (const id of ['lay-B', 'lay-C']) { const scene = structuredClone(server.scenes['lay-A']); scene.layout = { ...scene.layout, id, name: id }; server.scenes[id] = scene; }
  await server.attach(page);
  let jobs = 0;
  await page.route('**/api/simulations/compare', async route => {
    expect(route.request().postDataJSON().layoutIds).toHaveLength(2);
    jobs++; if (jobs === 3) server.scenes['lay-A'].layout.version++;
    await route.fulfill({ status: 202, json: { runId: `three-${jobs}`, status: 'queued' } });
  });
  await page.route('**/api/simulations/three-*', route => route.fulfill({ json: { runId: new URL(route.request().url()).pathname.split('/').at(-1), status: 'queued', progress: 0 } }));
  await page.goto('/exhibitions/ex-1/simulation');
  const panel = page.locator('.v3-three-comparison'); await panel.locator('summary').click();
  await panel.getByRole('button', { name: '세 시안 비교 실행' }).click();
  await expect(panel.getByRole('alert')).toContainText('비교 요청 중 배치·공간이 변경됐습니다.');
  expect(jobs).toBe(3); await expect(panel.locator('.v3-result-card')).toHaveCount(0);
});
