import { test, expect } from '@playwright/test';
import { FixtureServer } from './mock';
import { clickFixtureWorld } from './editor3d-helpers';

test('3D raycast waits for lock grant and draft before accepting a floor placement click', async ({ page }) => {
  const server = new FixtureServer(); server.scenes['lay-A'].placements = [];
  let grantLock!: () => void;
  server.lockGrantGate = new Promise<void>(resolve => { grantLock = resolve; });
  await server.attach(page);
  try {
    await page.goto('/exhibitions/ex-1/3d');
    await expect(page.getByRole('status').filter({ hasText: '실시간 연결됨' })).toBeVisible();
    await expect(page.locator('.v3-three canvas')).toBeVisible();
    const artwork = page.getByRole('button', { name: /테스트 조각/ });
    await artwork.click();
    await expect.poll(() => server.lockAcquisitions).toEqual(['art-2']);
    expect(server.locks.size).toBe(0);
    await expect(artwork).toBeDisabled();
    await expect(page.getByLabel('가로 위치 x (m)')).toHaveCount(0);
    // A click with no acquired lease must not queue a mutation for later replay.
    await clickFixtureWorld(page, 3, -.015, 3);
    expect(server.requests.filter(r => r.method === 'PUT')).toHaveLength(0);
    grantLock();
    await expect(artwork).toHaveClass(/\bselected\b/);
    await expect(artwork).toBeEnabled();
    const x = page.getByLabel('가로 위치 x (m)');
    await expect(x).toBeEnabled(); await expect(x).toHaveValue('6');
    expect(server.locks.has('lay-A:art-2')).toBe(true);
    await clickFixtureWorld(page, 3, -.015, 3);
    await expect.poll(async () => Number(await x.inputValue())).toBeCloseTo(3, 1);
    await page.getByRole('button', { name: '배치 저장' }).click();
    await expect.poll(() => server.scenes['lay-A'].placements.length).toBe(1);
    const write = server.requests.find(r => r.method === 'PUT' && r.path.endsWith('/placements/art-2'));
    expect(write?.body).toMatchObject({ expectedVersion: 0, placement: { mode: 'floor' } });
    expect(server.scenes['lay-A'].placements[0]).toMatchObject({ version: 1, mode: 'floor' });
  } finally { grantLock(); }
});
