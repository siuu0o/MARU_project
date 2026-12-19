// B (ADR-0008 addendum): one-glance conclusion for a two-layout run. Server metrics only; rules in comparison.ts.
import type { Layout, Operations } from '../../lib/api/generated/contract';
import { compareMetric, formatValue, summarizeComparison, type MetricKind } from './comparison';

type Result = Operations['get_api_simulations_runid_results']['response'];
const METRICS: Array<[string, string, MetricKind]> = [
  ['meanTravelDistanceM', '이동 거리', 'distance'],
  ['meanTravelTimeSec', '이동 시간', 'time'],
  ['meanCongestionWaitSec', '혼잡 대기', 'wait'],
];

/** The run's layouts in the exhibition's layout-list order (the first one is the baseline). */
export function orderedRunLayouts(result: Result, layouts: Layout[]) {
  const rank = (id: string) => { const index = layouts.findIndex(layout => layout.id === id); return index < 0 ? Number.MAX_SAFE_INTEGER : index; };
  return [...result.layouts].sort((a, b) => rank(a.layoutId) - rank(b.layoutId))
    .map(item => ({ ...item, name: layouts.find(layout => layout.id === item.layoutId)?.name ?? item.layoutId }));
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function ConclusionSummary({ result, layouts }: { result: Result; layouts: Layout[] }) {
  const ordered = orderedRunLayouts(result, layouts);
  if (ordered.length !== 2) return <section className="v3-conclusion" aria-label="비교 결론"><p className="hint">두 시안을 비교한 실행에서만 요약을 보여줘요.</p></section>;
  const [base, compare] = ordered, names = { base: base.name, compare: compare.name };
  const rows = METRICS.filter(([key]) => finite(base.metrics[key]) && finite(compare.metrics[key])).map(([key, label, kind]) => ({
    key, label, ...compareMetric(base.metrics[key], compare.metrics[key], base.metrics[`std_${key}`], compare.metrics[`std_${key}`], kind, names),
  }));
  if (!rows.length) return <section className="v3-conclusion" aria-label="비교 결론"><p className="hint">이 실행에는 비교할 지표가 없어요.</p></section>;
  const summary = summarizeComparison(rows, names);
  return <section className="v3-conclusion" aria-label="비교 결론">
    <h3>{summary.title}</h3>
    <p className="v3-conclusion-sentence">{summary.sentence}</p>
    <div className="v3-conclusion-cards">{rows.map(row => {
      const largest = Math.max(Math.abs(row.base), Math.abs(row.compare));
      const bar = (side: 'base' | 'compare', name: string, value: number) => <div className={`v3-conclusion-bar ${row.better === side ? 'better' : ''}`}>
        <span>{name}</span><i><b style={{ width: `${largest > 0 ? Math.abs(value) / largest * 100 : 0}%` }} /></i><em>{formatValue(row.kind, value)}</em></div>;
      return <article className="v3-conclusion-card" key={row.key} aria-label={`${row.label}: ${row.badge}`}>
        <h4>평균 {row.label}</h4>
        {bar('base', base.name, row.base)}{bar('compare', compare.name, row.compare)}
        <p className={`v3-badge ${row.better ? 'good' : 'same'}`}>{row.badge}</p>
      </article>;
    })}</div>
    <p className="hint">값이 작을수록 좋아요. 기준은 시안 목록의 첫 시안({base.name})이에요.</p>
  </section>;
}
