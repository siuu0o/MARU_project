# ADR-0008: 재생 화면은 B(Claude)가 프론트까지 구현 — AGENTS.md 작업 분리 예외

- 날짜: 2026-11-29
- 결정: 사용자(B) 지시 "재생화면만 해줘". A 토큰 부족과 ADR-0007 데이터와의 직접 연결 때문에 **재생 화면 한 기능만** B가 구현한다.
- 상태: Accepted
- 범위(이 파일들만): `frontend/src/features/analysis/replay.ts`(신규), `ReplayComparison.tsx`(신규),
  `frontend/src/pages/SimulationPanel.tsx`(결과 분석 탭에 한 줄 연결), `frontend/src/v3.css`(재생 스타일 추가),
  `frontend/package.json`(`npm test`에 새 단위 테스트 파일 추가), `frontend/tests/v3/replay.test.mjs`,
  `frontend/tests/v3/p2-server-browser/replay.spec.ts`(신규).
  그 밖의 A 화면(채팅 WS 중복, 관람 캔버스 테스트 등)은 계속 A 담당이다.
- 유지한 규칙: 계약·생성 타입은 생성기로만, 검증 기준은 A와 동일(`npm ci && typecheck && build`, unit, 브라우저 E2E), 서버를 믿고 로컬 캐시를 진실로 삼지 않음.
- 화면: 결과 분석 탭, 두 시안을 시안 목록 순서로 나란히, 같은 시계. 평면도(벽·입구·작품 이름) 위 누적 체류 히트맵(지금 시점까지 두 시안 중 큰 값을 공통 색 기준, 제곱근 스케일)과
  관람객 점(1초 프레임 사이 보간, 혼잡 대기는 붉은 점). 칸/부드러운 방식, 재생·처음부터·배속·위치 슬라이더, "관람 마친 사람 N/총원 · 평균 이동 거리".
  재생 데이터가 없는 이전 실행은 안내 문구.
- A와의 조율: A에게 이 파일들을 동시에 수정하지 말라고 알린다. 충돌 시 이 ADR의 범위가 기준.

## 추가 범위 (2026-11-29): 결과 분석 탭 정리
- 결정: 사용자(B) 지시 "네가 진행해줘. 제안대로 해". 결과 분석 탭의 **배치·요약 표현만** B가 정리한다. 브랜치 `feature/a-analysis-page-restructure`, 통합 전에 전체 화면 스크린샷으로 사용자 승인.
- 범위(이 파일들만): `frontend/src/features/analysis/comparison.ts`(신규, 순수 함수), `ConclusionSummary.tsx`(신규), `ArtworkMetrics.tsx`(작품별 한 줄 비교 + 원본 표를 자세한 정보로),
  `ObservationPanel.tsx`(접기, 기록 0개면 안내만), `frontend/src/pages/SimulationPanel.tsx`(analysis 모드만 순서 변경; simulation 탭 화면은 그대로), `frontend/src/v3.css`,
  `frontend/package.json`(단위 테스트 추가), `frontend/tests/v3/comparison.test.mjs`(신규), 분석 화면을 확인하는 기존 E2E 3개의 문구·위치 갱신(`browser/p1-analysis.spec.ts`, `browser/editor.spec.ts`, `p1-server-browser/p1.spec.ts`).
- 화면 순서: 상태 한 줄(완료 · 엔진 버전) → 결론(제목·한 문장·지표 카드 3개: 이동 거리, 이동 시간, 혼잡 대기) → 재생(변경 없음) → 작품별 방문율(작품당 한 줄) → 실제 관람 기록 비교(접힘) → 자세한 정보(접힘: 실행 ID 조회, 다시 불러오기, 시안별 지도·경로, JSON, 원본 표, 판정 규칙).
- 판정 규칙(서버 값만 사용, 계약 변경 없음): 기준안 = 실행에 포함된 시안 중 **시안 목록 순서상 첫 시안**. 값은 작을수록 좋음.
  두 시안 차이가 반복 간 표준편차(`std_<지표>`, 둘 중 큰 값)보다 클 때만 '뚜렷함', 표준편차가 없거나 0이면 큰 값 대비 5% 이상일 때. 작품 방문율도 같은 규칙(`std_visitRate_<id>`).
  완료 관람객 수는 결론 카드에서 제외(자세한 정보에 표시). 두 시안이 아닌 실행은 요약 대신 안내 문구.
- 표본 경로(2026-12-19 사용자 결정): 엔진이 저장하는 표본 경로는 첫 반복에서 **먼저 입장한 3명**이라 대표성이 없어, 결과 분석 화면에서는 경로 체크박스 2개(겹쳐 보기, 3D)를 숨긴다.
  `ResultMap.tsx`에 `samplePaths`(기본 true) 옵션만 추가했으므로 시뮬레이션 탭은 그대로다. '경로 JSON' 링크는 유지해 기획서의 '샘플 대표 경로' 출력 요건을 지킨다.
- 재생 기본 상태(2026-12-19 사용자 요청): 재생 화면은 **최종 결과(전체 누적 히트맵)** 로 열리고, '새로 하기'가 0초부터 다시 재생한다(기존 '처음부터').
  끝난 뒤 '다시 재생'이 곧바로 멈추던 버그(시계가 끝 시점에 남아 있음)를 고쳐 처음부터 재생한다.
- A와의 조율: 위 파일을 동시에 수정하지 말 것. 충돌 시 이 ADR 범위가 기준.
