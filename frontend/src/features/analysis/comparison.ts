// Result-analysis comparison rules (pure, unit-tested in tests/v3/comparison.test.mjs). Server values only.

export type Side = 'base' | 'compare';
export type MetricKind = 'distance' | 'time' | 'wait';
export type MetricComparison = {
  key: string; label: string; kind: MetricKind; base: number; compare: number; diff: number;
  better: Side | null; significant: boolean; rule: 'std' | 'relative'; badge: string;
};

/** Relative fallback when no usable repeat-to-repeat spread exists (e.g. a single repetition). */
export const RELATIVE_THRESHOLD = 0.05;

/** Korean subject particle 이/가 for the last character (Hangul batchim, Latin/digit by pronunciation). */
export function subject(word: string): string {
  const last = word.trim().slice(-1), code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return word + ((code - 0xac00) % 28 ? '이' : '가');
  if (/[lmnrLMNR0136789]/.test(last)) return word + '이';
  return word + '가';
}
/** Topic particle 은/는. */
export function topic(word: string): string {
  const code = word.trim().slice(-1).charCodeAt(0);
  return word + (code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 ? '은' : '는');
}

export function formatValue(kind: MetricKind, value: number): string {
  if (kind === 'distance') return `${value.toFixed(1)}m`;
  if (kind === 'time') return `${Math.round(value)}초`;
  return `${value.toFixed(1)}초`;
}

/** Smaller is better for every metric here. Significant when |diff| exceeds the larger repeat-to-repeat
 *  standard deviation; without a positive spread, when |diff| is at least 5% of the larger value. */
export function compareMetric(base: number, compare: number, baseStd?: number, compareStd?: number,
  kind: MetricKind = 'distance', names: { base: string; compare: string } = { base: '기준안', compare: '비교안' }): Omit<MetricComparison, 'key' | 'label'> {
  const diff = compare - base, spread = Math.max(baseStd ?? 0, compareStd ?? 0);
  const rule = spread > 0 ? 'std' as const : 'relative' as const;
  const scale = Math.max(Math.abs(base), Math.abs(compare));
  const significant = diff !== 0 && (rule === 'std' ? Math.abs(diff) > spread : scale > 0 && Math.abs(diff) / scale >= RELATIVE_THRESHOLD);
  const better: Side | null = significant ? (diff > 0 ? 'base' : 'compare') : null;
  let badge = '비슷함';
  if (better) {
    const name = better === 'base' ? names.base : names.compare, gap = Math.abs(diff);
    if (kind === 'distance') badge = `${subject(name)} ${gap.toFixed(1)}m 짧음`;
    else if (kind === 'time') badge = `${subject(name)} ${Math.round(gap)}초 짧음`;
    else badge = `${subject(name)} ${Math.round(gap / scale * 100)}% 적음`;
  }
  return { kind, base, compare, diff, better, significant, rule, badge };
}

export function summarizeComparison(metrics: Array<Pick<MetricComparison, 'label' | 'better'>>, names: { base: string; compare: string }) {
  const by = (side: Side) => metrics.filter(metric => metric.better === side).map(metric => metric.label);
  const baseWins = by('base'), compareWins = by('compare'), similar = metrics.filter(metric => !metric.better).map(metric => metric.label);
  const clause = (labels: string[], name: string) => `${topic(labels.join('·'))} ${subject(name)}`;
  if (!baseWins.length && !compareWins.length)
    return { title: '두 안은 거의 비슷해요', sentence: `${topic(similar.join('·'))} 두 안의 차이가 반복 사이 흔들림 범위 안이에요.` };
  const tail = similar.length ? ` ${topic(similar.join('·'))} 비슷해요.` : '';
  if (!compareWins.length) return { title: `${subject(names.base)} 더 나아요`, sentence: `${clause(baseWins, names.base)} 나아요.${tail}` };
  if (!baseWins.length) return { title: `${subject(names.compare)} 더 나아요`, sentence: `${clause(compareWins, names.compare)} 나아요.${tail}` };
  return { title: '두 안은 장단점이 달라요', sentence: `${clause(baseWins, names.base)}, ${clause(compareWins, names.compare)} 나아요.${tail}` };
}

export type ArtworkVisit = { id: string; title: string; base?: number; compare?: number; baseStd?: number; compareStd?: number };
export type ArtworkRow = ArtworkVisit & { diffPp: number | null; significant: boolean; label: string };

/** One row per artwork (visit rates are fractions 0..1), sorted by the size of the change. */
export function pivotArtworkVisits(rows: ArtworkVisit[]): ArtworkRow[] {
  return rows.map(row => {
    if (row.base === undefined || row.compare === undefined) return { ...row, diffPp: null, significant: false, label: '한쪽 시안에만 배치' };
    const diff = row.compare - row.base, spread = Math.max(row.baseStd ?? 0, row.compareStd ?? 0);
    const significant = diff !== 0 && (spread > 0 ? Math.abs(diff) > spread
      : Math.abs(diff) / Math.max(row.base, row.compare) >= RELATIVE_THRESHOLD);
    const pp = Math.round(diff * 1000) / 10;
    return { ...row, diffPp: pp, significant, label: significant ? `뚜렷한 차이 ${pp > 0 ? '+' : ''}${pp.toFixed(1)}%p` : '비슷함' };
  }).sort((a, b) => Math.abs(b.diffPp ?? -1) - Math.abs(a.diffPp ?? -1));
}
