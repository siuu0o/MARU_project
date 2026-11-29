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
