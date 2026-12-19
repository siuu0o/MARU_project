// ADR-0008 (B): replay view against the real API + worker (ADR-0007 replay data).
import { test, expect } from '@playwright/test';
import { exhibition, wallArtwork, write } from './helpers';

test('replay: real worker run plays both layouts, seeks to the end and toggles drawing modes', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const show = await exhibition(page);
  await wallArtwork(page, show);
  const copy = await write(page, `/api/layouts/${show.layoutId}/duplicate`, { name: '재생 B' }); expect(copy.status()).toBe(201);
  const second = (await copy.json()).id as string;
  const compare = await write(page, '/api/simulations/compare', { exhibitionId: show.id, layoutIds: [show.layoutId, second], visitorCount: 8,
    repetitions: 1, minStaySec: 5, maxStaySec: 10, arrivalsPerHour: 600, seed: 3, cellSizeM: 0.5 });
  expect(compare.status()).toBe(202); const runId = (await compare.json()).runId as string;
  await expect.poll(async () => (await (await page.request.get(`/api/simulations/${runId}`)).json()).status, { timeout: 90000 }).toBe('completed');
  const results = await (await page.request.get(`/api/simulations/${runId}/results`)).json();
  expect(results.layouts.every((item: { replay: { tickSec: number; agentCount: number } | null }) => item.replay?.tickSec === 1 && item.replay.agentCount === 8)).toBe(true);

  await page.goto(`/exhibitions/${show.id}/analysis?run=${runId}`);
  const replay = page.getByRole('region', { name: '관람객 이동 재생' });
  await expect(replay.getByRole('img', { name: /관람객 이동 재생/ })).toHaveCount(2);
  await expect(replay.locator('figcaption')).toHaveText(['A안', '재생 B']);   // layout order, not result order
  // Opens on the final result without any interaction (the whole cumulative heat map stays on screen).
  await expect(replay.getByRole('status')).toContainText('최종 결과');
  await expect(replay.locator('.v3-replay-stat')).toHaveText([/관람 마친 사람 8\/8명/, /관람 마친 사람 8\/8명/]);
  await replay.getByRole('slider', { name: '재생 위치' }).fill('100000');
  // Something was drawn: the heat layer changes canvas pixels away from the plain floor colour.
  const coloured = await replay.locator('canvas').first().evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data; let count = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - 0xf4) + Math.abs(data[i + 1] - 0xf1) + Math.abs(data[i + 2] - 0xea) > 60) count++;
    return count;
  });
  expect(coloured).toBeGreaterThan(500);
  await replay.getByRole('button', { name: '새로 하기' }).click();
  const seconds = async () => Number((await replay.getByRole('status').innerText()).match(/경과 (\d+)초/)?.[1] ?? -1);
  const start = await seconds(); await expect.poll(seconds).toBeGreaterThan(start);
  await replay.getByRole('button', { name: '일시정지' }).click();
  // At the end, 다시 재생 starts again from 0 s instead of stopping at once.
  await replay.getByRole('slider', { name: '재생 위치' }).fill('100000');
  await replay.getByRole('button', { name: '다시 재생' }).click();
  await expect(replay.getByRole('button', { name: '일시정지' })).toBeVisible();
  const total = Number((await replay.getByRole('status').innerText()).match(/\/ (\d+)초/)?.[1]);
  expect(await seconds()).toBeLessThan(total);
  await replay.getByRole('button', { name: '일시정지' }).click();
  await replay.getByRole('button', { name: '칸 방식' }).click();
  await expect(replay.getByRole('button', { name: '칸 방식' })).toHaveAttribute('aria-pressed', 'true');
  await expect(replay.getByRole('button', { name: '부드러운 방식' })).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});
