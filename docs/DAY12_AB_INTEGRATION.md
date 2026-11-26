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

## 아직 아닌 것

- worker를 켠 상태에서 실제 A* 완료 결과가 A 그래프에 표시되는 브라우저 확인 (A 검사는 queued까지만, 결과는 fixture).
- 이전에 보고된 "안쪽 벽 → 새로고침 후 남쪽 벽" 드래그 증상을 A의 snap 수정으로 같은 조건에서 재현 확인.
- EC2 재배포 (Day 11 OpenCV + 통합 프론트), 외부 HTTPS 두 기기(AT-20), 실제 S3 도면 분석.
