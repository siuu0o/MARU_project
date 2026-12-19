// Result-analysis comparison rules (B, ADR-0008 scope addendum).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareMetric, pivotArtworkVisits, subject, summarizeComparison, topic } from '../../src/features/analysis/comparison.ts';

const names = { base: '예시안', compare: 'A안' };
const all = (d, t, w) => [
  { label: '이동 거리', ...compareMetric(d[0], d[1], undefined, undefined, 'distance', names) },
  { label: '이동 시간', ...compareMetric(t[0], t[1], undefined, undefined, 'time', names) },
  { label: '혼잡 대기', ...compareMetric(w[0], w[1], undefined, undefined, 'wait', names) }];

test('actual run values: distance and time favour 예시안, waiting favours A안 → trade-off title', () => {
  const metrics = all([29.18, 43.39], [37.19, 55.15], [2.41, 0.14]);
  assert.deepEqual(metrics.map(m => m.badge), ['예시안이 14.2m 짧음', '예시안이 18초 짧음', 'A안이 94% 적음']);
  assert.ok(metrics.every(m => m.rule === 'relative' && m.significant));
  assert.deepEqual(summarizeComparison(metrics, names), { title: '두 안은 장단점이 달라요', sentence: '이동 거리·이동 시간은 예시안이, 혼잡 대기는 A안이 나아요.' });
});

test('small differences everywhere → nearly the same', () => {
  const metrics = all([30, 30.5], [40, 41], [2, 2.05]);
  assert.ok(metrics.every(m => !m.significant && m.badge === '비슷함'));
  assert.equal(summarizeComparison(metrics, names).title, '두 안은 거의 비슷해요');
});

test('repeat-to-repeat spread decides when it is positive; zero spread falls back to 5%', () => {
  assert.equal(compareMetric(10, 12, 1.5, 2.5, 'distance', names).significant, false);   // 2 < 2.5
  assert.equal(compareMetric(10, 13, 1.5, 2.5, 'distance', names).badge, '예시안이 3.0m 짧음');
  const single = compareMetric(10, 10.4, 0, 0, 'distance', names);                        // one repetition
  assert.equal(single.rule, 'relative'); assert.equal(single.significant, false);
});

test('one side better on every significant metric → that side wins, similar ones listed', () => {
  const metrics = all([40, 30], [50, 40], [3, 3.05]);
  assert.deepEqual(summarizeComparison(metrics, names), { title: 'A안이 더 나아요', sentence: '이동 거리·이동 시간은 A안이 나아요. 혼잡 대기는 비슷해요.' });
});

test('artwork visits: one row per artwork, std threshold, sorted by change', () => {
  const rows = pivotArtworkVisits([
    { id: 'a1', title: '작품 1', base: .789, compare: .799, baseStd: .0534, compareStd: .03 },
    { id: '3d', title: '3D', base: .763, compare: .857, baseStd: .0369, compareStd: .02 },
    { id: 'x', title: '한쪽', base: .5 }]);
  assert.deepEqual(rows.map(r => [r.title, r.label]), [['3D', '뚜렷한 차이 +9.4%p'], ['작품 1', '비슷함'], ['한쪽', '한쪽 시안에만 배치']]);
  assert.equal(rows[0].diffPp, 9.4);
});

test('Korean particles follow the final sound', () => {
  assert.deepEqual([subject('예시안'), subject('B 시안'), subject('재생 B'), subject('시안 2'), subject('시안 1')], ['예시안이', 'B 시안이', '재생 B가', '시안 2가', '시안 1이']);
  assert.deepEqual([topic('이동 거리'), topic('이동 시간')], ['이동 거리는', '이동 시간은']);
});
