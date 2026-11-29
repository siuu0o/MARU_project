export type Heatmap = { rows: number; cols: number; cellSizeM: number; counts: number[] };
export function object(value: unknown): Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
export function heatmap(value: unknown): Heatmap {
  const data = object(value), { rows, cols, cellSizeM, counts } = data;
  if (typeof rows !== 'number' || typeof cols !== 'number' || !Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 || rows * cols > 250000
    || typeof cellSizeM !== 'number' || !Number.isFinite(cellSizeM) || cellSizeM <= 0 || !Array.isArray(counts) || counts.length !== rows * cols
    || !counts.every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0)) throw new Error('히트맵 결과 형식을 확인할 수 없습니다.');
  return { rows, cols, cellSizeM, counts };
}
export function paths(value: unknown, grid: Heatmap): number[][][] {
  const repeats = object(value).repeatPaths;
  const first = Array.isArray(repeats) ? object(repeats[0]) : object(value);
  return (Array.isArray(first.samplePaths) ? first.samplePaths : []).slice(0, 3).map(item => object(item).cells).filter((cells): cells is number[][] =>
    Array.isArray(cells) && cells.length <= 100000 && cells.every(cell => Array.isArray(cell) && cell.length === 2
      && cell.every(Number.isInteger) && cell[0] >= 0 && cell[0] < grid.rows && cell[1] >= 0 && cell[1] < grid.cols));
}
export async function artifact(url: string, signal?: AbortSignal): Promise<unknown> {
  const target = new URL(url, window.location.origin);
  if (!['http:', 'https:'].includes(target.protocol) && !(target.protocol === 'data:' && target.href.startsWith('data:application/json'))) throw new Error('지원하지 않는 결과 파일 주소입니다.');
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(target, { credentials: 'omit', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!response.ok) throw new Error(`결과 파일을 불러오지 못했습니다 (${response.status}). 결과 주소를 새로 발급해 주세요.`);
  const text = await response.text(); if (text.length > 20 * 1024 * 1024) throw new Error('결과 파일이 표시 가능한 크기를 초과합니다.');
  return JSON.parse(text);
}
