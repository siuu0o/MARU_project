import type { Operations } from '../../lib/api/generated/contract';
type Results = Operations['get_api_simulations_runid_results']['response'];
export function combineThreeWay(results: Results[], ids: string[]): Results {
  if (results.length !== 3 || new Set(ids).size !== 3) throw new Error('세 시안과 세 비교 결과가 필요합니다.');
  if (new Set(results.map(result => result.engineVersion)).size !== 1) throw new Error('엔진 버전이 달라 세 시안을 비교할 수 없습니다.');
  const layouts = ids.map(id => {
    const entries = results.flatMap(result => result.layouts).filter(layout => layout.layoutId === id);
    if (entries.length !== 2) throw new Error('각 시안의 비교 결과가 두 번씩 있어야 합니다.');
    const serialize = (metrics: Record<string, number>) => JSON.stringify(Object.keys(metrics).sort().map(key => [key, metrics[key]]));
    if (serialize(entries[0].metrics) !== serialize(entries[1].metrics)) throw new Error('같은 시안의 반복 결과가 다릅니다. 입력·버전을 확인한 후 다시 실행하세요.');
    return entries[0];
  });
  // A display group only: the UI lists all three real server run IDs.
  return { ...results[0], layouts };
}
