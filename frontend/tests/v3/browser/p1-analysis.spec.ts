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
  const cards = page.locator('.v3-result-card'); await expect(cards).toHaveCount(2);
  await expect(cards.locator('figcaption')).toContainText(['진함 10.000', '진함 10.000']);
  await expect.poll(async () => {
    const colors = await cards.locator('canvas').evaluateAll(elements => elements.map(element => [...(element as HTMLCanvasElement).getContext('2d')!.getImageData(5, 5, 1, 1).data]));
    return colors.length === 2 && JSON.stringify(colors[0]) === JSON.stringify(colors[1]);
  }).toBe(true);
  await expect(page.getByRole('heading', { name: '작품별 예측 관람' })).toBeVisible();
  await expect(page.locator('.v3-artwork-metrics table')).toContainText('50.00 %');
});
