# Day 12 A+B 통합 결과

검증일: 2026-11-26 (Asia/Seoul), 통합 담당 B.

## Git

- 브랜치 `feature/b-day12-integration`, worktree `/private/tmp/maru-day12-integration`.
- B `feature/b-day12-worker @ c9ed33b`에 A `origin/feature/a-day10-integration @ ae60fa8`을 일반 merge (`e52539d`).
- A 브랜치는 `b241cc6`(11/18)에서 분기해 A의 Day 8 수정(2D/3D/WS 실서버, 교차 preview)이 없었다.
  B 쪽에 이미 포함된 Day 8 통합 `bb0f504`와 합쳐지면서 충돌 7개가 났고, 모두 양쪽 변경을 유지하도록 해결했다.

| 파일 | 해결 |
| --- | --- |
| `frontend/src/features/collaboration/client.ts` | 잠금 해제 시 Day 8 `clearPreview` + A의 `scheduleExpiry` 둘 다 유지 |
| `frontend/src/App.tsx` | Day 8 InvitePage key 유지 + A의 공개 전시 route 추가 |
| `frontend/package.json` | Day 8 `test:e2e:integration`(cross-editor grep)은 **`test:e2e:cross-editor`로 이름 변경**. `test:e2e:integration`은 A의 새 config |
| `frontend/tsconfig.json`, `.gitignore`, `README.md` | 양쪽 항목 합집합 |
| `docs/test-results/AT-13.md` | B 서버 기록 뒤에 A UI 기록을 별도 절로 추가 |

backend/contracts/fixtures/생성 타입은 merge로 변경되지 않았다 (A 변경은 frontend와 AT-13 문서뿐).

## 실행한 검사 (통합 HEAD `e52539d`, Mac, Node 24.22.3 / npm 11.19.1, Chrome)

| 명령 | 결과 |
| --- | --- |
| `npm ci` / `npm run typecheck` / `npm run build` | 성공 (기존 큰 chunk 경고) |
| `npm test` | 16 passed |
| `npm run test:e2e` (fixture) | 14 passed |
| `npm run test:e2e:integration` (A 실서버: 도면 보정·시뮬레이션 등) | 7 passed |
| `npm run test:e2e:ws:server` (2D↔2D 협업 + 교차 preview) | 4 passed |
| `npm run test:e2e:2d:server` | 2 passed |
| `npm run test:e2e:3d:server` | 4 passed |
| `npm run test:e2e:auth` | 1 passed, 2 failed → A 수정 `119c1aa` 반영 후 **3 passed** (아래) |
| backend `pytest -q` 전체 | 149 passed, 2 xfailed (ADR-0001 기존 공백) |
| `tools/check_contracts.py` | PASS: 47 operations, 25 domain types |

### auth 실패 2건 — A 확인 필요

`auth-server.spec.ts`의 `createExhibition`이 사이드바 링크 `◫ 전시 관리`를 클릭하는데,
A의 Day 10 메뉴 개편으로 이 항목은 전시를 선택했을 때만 보이는 하위 메뉴로 바뀌었다 (45초 timeout).
A 브랜치의 같은 테스트도 동일한 단계를 사용하며, A의 Day 12 보고서에는 auth 실행 기록이 없다.
따라서 merge로 생긴 실패가 아니라 A UI 변경에 테스트가 따라가지 않은 것으로 판단한다
(A 브랜치 단독으로 auth를 다시 돌려 확인하지는 않았다). 제품 동작 결함이 아닌 테스트 선택자 문제로 보이며 A 담당 수정이다.

**해결:** A가 통합 브랜치에서 분기한 `fix/a-day12-auth-navigation @ 119c1aa`로 테스트 이동 경로를
항상 보이는 `▣ 내 전시` 링크로 바꿨다 (테스트 1개 파일 + `frontend/docs/TEAM_A_DAY12_AUTH_FIX.md`, 제품/백엔드/계약 불변).
통합 브랜치에 fast-forward로 반영 후 B Mac Chrome 재실행: typecheck 성공, `test:e2e:auth` **3 passed**,
`test:e2e:cross-editor` **1 passed**.

## B 단독 로컬 공동 검증 (통합 HEAD `949bd4d`)

환경: 임시 SQLite + Alembic head, **변경 없는 API와 실제 `app.simulation.worker` 별도 프로세스가 같은 DB 사용**,
A의 loopback 객체 저장소(S3 대역, AWS 호출 없음), Vite, Mac Chrome headless. 실제 UI 조작(Playwright 라이브러리).
검증 스크립트는 저장소에 커밋하지 않았고 결과만 [day12-ab-local](test-results/day12-ab-local/)에 남겼다.

### 1. 실제 worker 결과의 A 비교 UI 표시 — 통과

- UI로 PNG 업로드 → 벽 배치 저장 → 시안 복제 후 다른 offset 저장 → 시뮬레이션 화면 기본값
  (100명×2안×10회, seed 42)으로 `A/B 비교 시작` → compare **202**.
- worker가 실제 A* 계산 → UI 상태 `완료`, 결과 카드 2개. UI 제출부터 완료 표시까지 **8.4초** (Mac, 소규모 1작품, 성능 기준 아님).
- 카드의 평균 이동 거리·완료 관람객 값이 `GET /results` API 값과 일치. heatmap/path URL 4개 모두 200 + JSON.
- 새로고침 후에도 runId로 같은 결과 표시. pageerror 0.

### 2. 벽 드래그 표시/저장 정합성 — A 수정으로 해결 확인

같은 스크립트로 작품을 벽 바깥 대각선(+90px, +90px)으로 드래그 → 저장 → 새로고침하고, 캔버스 안 마커 위치를 비교했다.

| 프론트 | 드롭 직후 마커 (canvas px) | 새로고침 후 | 차이 | 저장값 |
| --- | --- | --- | --- | --- |
| 수정 전 `c9ed33b` | (287, 124.5) — 마우스 위치, 벽에서 이탈 | (287, 34.5) — 북쪽 벽 | **90px** | north, offset 5.02 |
| 통합 `949bd4d` | (287, 34.5) — 벽에 snap | (287, 34.5) | **0px** | north, offset 5.02 |

수정 전에는 화면에 마우스 위치가 표시되지만 서버에는 원래 벽 투영값이 저장돼, 새로고침하면 작품이 벽으로 "돌아가는" 것처럼 보였다.
이는 사용자 보고 증상과 같은 원인이며 서버 저장은 두 경우 모두 정상이다. A의 `PlanCanvas` snap 수정 후 재현되지 않는다.
(벽 간 이동 UX는 범위 밖이다. 다른 벽으로 옮기는 기능은 기존대로 inspector에서 수행.)

### B 후순위 메모

반복 집계가 모든 숫자 키에 mean/std를 적용해 결과 `metrics`에 `repeatId`(평균 4.5), `std_repeatId`, `std_std*` 같은 무의미한 키가 포함된다.
계약(`additionalProperties: number`)은 위반하지 않고 A UI는 4개 지표만 표시해 사용자 영향은 없다.
정리 시 EC2 결과 hash 증거가 바뀌므로 별도 `fix/b-*`에서 회귀와 함께 처리한다.

## EC2 배포 — 완료

통합본 `0813cf4`을 EC2에 배포했다 (Day 11 OpenCV + 통합 프론트 dist). 실제 S3 도면 분석 AT-13 서버 흐름 통과,
기존 데이터 불변, EC2 전원 재기동 후 서비스 자동 기동 확인. 상세: [day12-integration-ec2](test-results/day12-integration-ec2/README.md).

## 아직 아닌 것

- 외부 HTTPS(터널 사용 여부 결정 필요) → 브라우저 Secure 쿠키, 외부 두 기기 AT-20, EC2 위 실제 UI 조작.
- 운영 백업 복구 전체 AT-19, CloudWatch 실제 수집.
