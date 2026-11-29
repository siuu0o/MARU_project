# 팀원 A · Day11~15 구현·프론트 검증 결과

> 최신 후속: [P2 진행 결과·관리 동선](TEAM_A_P2_RESULTS.md). B `2de51e3`의 복구 수정 통합 후 전체 pytest 178 passed / 2 xfailed로 확인했다. 아래 Windows 복구 2건 실패는 수정 전 실행 이력이다.

> 후속 요청서 대조: [미완료 선택 항목인 벽 간 드래그 추가 및 검증](TEAM_A_DAY13_15_REQUEST_FOLLOWUP.md). 아래는 기존 Day11~15 필수 기능 검증 기록이다.

기준일: 2026-11-29 KST. 최종 전달 브랜치: **`feature/a-day11-15-completion`**.
기준 소스는 최신 B Day13 통합 `86ae771`을 포함한 A 편집기 `40763d5`다. 별도 worktree `.worktrees/a-editor-controls`에서 작업했고, 원본 폴더의 README와 미커밋 초안은 보존했다. 전체 출시/실제 AWS 수용 완료 판정은 아래 남은 항목과 구분한다.

## Day별 결과

| 일정 | A 구현·검증 |
| --- | --- |
| Day11~12 | 기존 도면 업로드·선택 후보 보정·geometry 확정 재사용 및 실서버 재검증. worker 상태·실제 결과 지표, 공통 색 범위의 A/B 히트맵·대표 경로, 작품별 방문율/평균 감상 시간/반복 표준편차 |
| Day13~14 | 기본 미선택 동의, 방문 토큰 전용 scene, PointerLock/WASD·벽/문/회전 조각 충돌, 1초 위치·상세 열람 로그, 종료·현재/이전 방문 개별 철회, 관측/예측 정규화 비교, 선택 시안 CSV/JSON |
| Day15 | 페이지 오류 복구, 만료 결과 URL 재조회, 상태/오류/표본 한계 표시, 모바일 표시, 정지 중 3D demand 렌더링·DPR 제한, 회귀·시연 자료·B 인수인계 |
| 승인 ADR-0003 | 시안 이름 변경 UI. 배치·시안 버전 불변, 공개/권한 제한 유지. 생성·검증 도구의 기본 소스를 저장소 계약 48 ops로 정렬 |

기능 보존 커밋: 분석/출력 `0b6d183` (`feature/a-analysis-export`), 관람 `09f082f` (`feature/a-visitor-consent`). 최종 브랜치는 두 기능과 테스트·문서를 모두 포함한다.

## 실행과 실제 증거

Windows / Node24.22.3 / npm11.19.1 / Python3.12.10 / 설치된 Edge headless/software WebGL.

| 검사 | 결과 |
| --- | --- |
| `npm ci` | 148 packages, 성공, audit 0 |
| `npm run typecheck`, `npm run build` | 성공, 기존 큰 chunk 경고 유지 |
| `npm test` | **21 passed** |
| `npm run test:e2e` | **19 passed**, 편집·잠금·카메라·공통 색 최대값/픽셀 비교 포함 |
| `npm run test:e2e:integration` | **8 passed**, 실제 B 앱·DB·WS·파일 검증·도면 후보 승인·미동의 차단 |
| `npm run test:e2e:p1` | **4 passed**, 실제 worker 완료·로그·철회·비공개 전환·다운로드 |
| `npm run test:e2e:auth` | **3 passed**, 회원 인증·CSRF·초대 |
| `npm run test:e2e:cross-editor` | **1 passed**, 서로 다른 두 계정의 2D↔3D 잠금/preview/commit/reconnect |
| `tools/check_contracts.py` | PASS, 48 operations / 25 domain types / fixtures |
| `frontend/scripts/check-browser-contracts.py` | PASS, 현재 계약으로 154개 fixture REST 교환 검증 |
| backend 전체 pytest | 같은 B 트리에 대해 본 세션 **175 passed / 2 failed / 2 xfailed**. 실패는 아래 B 전달 항목이며 전체 green으로 보고하지 않는다 |

P1은 실제 FastAPI/SQLite/WS/worker이며 API·인증·DB 계산을 mock하지 않는다. 객체 전송만 테스트 전용 loopback S3로 대체해 실제 AWS 서명·권한·배포 성능을 주장하지 않는다. 테스트 전용 worker는 별도 임시 DB를 사용하고 자동 종료한다.

100명×2안×10회·seed42 실제 계산을 두 번 수행해 지표가 동일함을 확인했다. [측정 JSON](test-results/day11-15/local-worker-measurement.json)은 시뮬레이션 페이지 진입부터 완료 결과 카드까지의 **로컬 UI wall-clock**이며 엔진 단독 CPU/EC2 benchmark가 아니다. 실제 관람 1개 세션·상세 열람이 관측에 반영되고 철회 후 표본/위치 수가 0이 됐다. B 파일 다운로드 뒤 finalLayout은 A였다.

화면: [도면 후보](test-results/day11-15/floorplan-review.png), [동의 후 1인칭](test-results/day11-15/anonymous-first-person.png), [실제 결과/관측](test-results/day11-15/worker-results-and-observations.png), [B 시안 출력](test-results/day11-15/selected-b-export.png). 토큰·쿠키·원본 trace는 커밋하지 않았다.

## 파일과 계약

- `src/features/analysis/**`, `pages/SimulationPanel.tsx`, `ExportPanel.tsx`, `LayoutRename.tsx`, `ExhibitionPage.tsx`: 실제 결과·비교·출력·이름 변경.
- `src/features/visitor/**`, `pages/PublicExhibitionPage.tsx`, `lib/api/client.ts`: 방문 전용 인증·관람·전송·철회. `editor3d/Editor3D.tsx`는 기존 렌더러 export만 추가했다.
- `src/App.tsx`, `components/ui.tsx`, `v3.css`: 오류/반응형/성능. `frontend/scripts/**`: 현재 계약 기본값. 생성 파일의 타입은 동일하며 생성기로 헤더만 갱신했다. LF/경로 정규화로 기존 B source hash 값도 유지한다.
- `playwright.p1.config.ts`, `tests/v3/p1-server-browser/**`, `p1.test.mjs`, 기존 회귀: 실제 수용 검사·현재 fixture 소스. frozen 참조는 원본 UI 캡처에서만 사용한다.
- backend/contracts/infra/fixtures 원본은 변경하지 않았다. DB source-of-truth·Placement·WS 잠금·CSRF·권한 정책을 변경하지 않았다. 새 라이브러리/서비스/실 AWS 비용 변화 없음.

## 실제 남은 항목과 B 전달

1. **Windows 백엔드 복구 도구 2건:** `test_verify_recovery.py`의 snapshot/verify 검사. `verify_recovery.py`에서 복원 DB 조회 후 SQLite 연결이 남아 임시 restored.db 제거 시 WinError32가 난다. B 소유 코드여서 수정하지 않았다. 성공 테스트만 골라 전체 성공으로 표시하지 않았다. 기존 finish/revoke 422 계약 공백은 2 xfail이다.
2. B가 이 브랜치를 통합·빌드해 EC2 프론트 dist를 재배포하고 최신 서버/worker와 확인해야 한다. 기존 웹 URL에는 Git push만으로 반영되지 않는다.
3. 실제 HTTPS Secure 쿠키·S3 서명/CORS/만료·외부 물리 기기 2대 AT-20·운영 복구 AT-19는 공동 검증이다. 로컬 두 context로 대체하지 않는다. 이 조건을 해결하기 전 전체 서비스/모든 AT 완료로 보고하지 않는다.
4. 관람은 데스크톱 키보드/마우스 기준이다. 모바일 소개/결과/출력은 반응형이나 터치 1인칭 이동은 이번 기준에 추가하지 않았다. 기록 전송 결과 불명 시 중복 전송 대신 누락 가능성을 표시한다.
5. PDF·채팅·작품 승인/소유권 양도 등 P2는 범위 밖이다. 이력은 같은 탭의 임시 토큰으로만 복원한다.

시연·재실행은 [Day15 안내](TEAM_A_DAY15_DEMO.md), 수용 기록은 저장소 `docs/test-results/AT-16.md`, `AT-17.md`, `AT-18.md`를 따른다.
