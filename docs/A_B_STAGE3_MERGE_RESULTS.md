# A 프론트 병합 및 기본 검증 — 3단계 결과

2026-11-18 / 브랜치 feature/b-day8-integration / worktree /private/tmp/maru-day8-integration.
이 문서가 이번 단계의 결과다. 이전 B 보고서들은 각 작성 시점의 기록으로 유지한다.

## 병합

- 시작 HEAD: e873999c01e69b25ae14875c4d20f6144706bcef
- 병합 A 브랜치: fix/a-auth-csrf-flow
- A HEAD: 6c8547ba549fac7c4b0340f1c1ed0da538c0b668
- 일반 merge 커밋: b652803dee568944b5e3b6f2bf17fdec5653c10b
- 충돌 없음. 기존 A 브랜치를 중복 개별 병합/cherry-pick하지 않음.
- A P0(798a45e) → Node24(bcc6843) → 결과 문서(0a15844)가 모두 A 최신 브랜치의 조상임을 확인.
- A 최신 브랜치는 B 원본 기능/수정/보고서도 일반 merge로 포함하고 있었다.
  backend/infra/contracts/fixtures/AGENTS/기획서가 B 통합 시작점과 동일함을 확인한 뒤 병합했다.
- frontend/.nvmrc/.team-reference는 병합한 A 브랜치의 내용과 동일하다. 병합 뒤 기능 코드를 수정하지 않았다.

## CSRF 수정 확인

A의 API client는 모든 POST/PUT/PATCH/DELETE에 일괄 CSRF를 요구하던 동작을 제거했다.
코드 생성기가 공유 OpenAPI의 필수 X-CSRF-Token 헤더를 읽어 requiresCsrf metadata를 생성하며,
client는 이 값이 true인 요청에만 CSRF를 조회·첨부한다.

- 가입/로그인: 선행 CSRF 조회/헤더 없이 세션 쿠키 포함 요청.
- 로그아웃 및 보호된 회원 상태 변경: 현재 세션의 CSRF 요구 유지.
- 가입/로그인/로그아웃 성공 후 CSRF 캐시 제거.
- 비로그인 CSRF 조회401, 보호 쓰기401, 토큰 누락/오류403을 mock에서도 검사하도록 보완.
- 프론트 단위 테스트14개 및 전체 fixture E2E의 인증 관련 항목 통과.
- 생성 metadata 47/47이 고정 OpenAPI 헤더 선언과 일치하고 source hash도 공통 계약과 일치.
- 공통 계약을 변경해 문제를 회피하지 않았다. 실제 B 서버와의 브라우저 인증 검증은 이번에 실행하지 않았다.

## 검증 환경

요청 버전 Node24.22.3/npm11.19.1을 /private/tmp/maru-stage3-runtime에 격리 준비했다.
Node 공식 배포 SHASUMS256, npm 배포 metadata의 sha512 integrity를 검증했다.
전역/default Node·npm이나 사용자 NVM 기본 설정은 변경하지 않았다.
기존 B backend/.venv를 재사용하여 통합 worktree의 backend를 테스트했다.

## 실제 실행 결과

| 검사 | 결과 |
|---|---|
| npm ci | PASS, lockfile 기준148개 설치 |
| npm run typecheck | PASS |
| npm run build | PASS, 2.19초 |
| npm test | 14 passed, 0 failed |
| 공통 계약·fixture checker | PASS, 47 operations / 25 domain types |
| backend pytest -q | 134 passed, 2 xfailed, 5 warnings / 6.16초 |
| Chrome fixture Playwright 전체 | 7 passed, 1 failed / 27.4초 |
| 실패한 3D raycast 시나리오 단독 재실행 | 1 failed |

백엔드는 이전 B 통합 결과134 passed/2 xfailed와 같다. xfail은 finish/revoke의 invalid-body422
공유 계약 문서 누락이다. 해당 공백과 TestClient/httpx deprecation 경고를 임의 제거하지 않았다.

npm ci에는 Mac optional fsevents@2.3.3 install script 미허용 경고가 있었다.
A의 esbuild 허용 정책을 유지하고 추가 스크립트를 임의 허용하지 않았다. 설치·빌드·단위 검사는 통과했다.
빌드는 기존 대형 chunk 경고가 있다(index 약691KB, Editor3D 약1,024KB, 압축 전).
기능/의존성/lockfile/경고 기준을 임의 변경하지 않았다. 보안 audit/강제 의존성 업데이트는 이번 범위에서 수행하지 않았다.

## 브라우저 검사 범위와 실패

이 Mac에는 Edge가 없고 Chrome이 있다. 기존 Edge 설정 파일은 변경하지 않았다.
merge HEAD의 git archive를 /private/tmp/maru-stage3-browser에 풀어 동일 소스를 검사했다.
임시 Playwright 설정에서 channel만 chrome으로 선택하고 설치한 의존성을 재사용했다.
화면 캡처/traffic 재생성이 통합 worktree의 기존 추적 파일을 덮어쓰지 않게 했다.

실행한 것은 기존 fixture transport를 사용하는 tests/v3/browser/editor.spec.ts 8개뿐이다.
실제 backend를 띄우는 test:e2e:auth, 기존 tests/integration.mjs 및 실제 API/WS 연동 검사는 실행하지 않았다.

실패한 시나리오:
`3D raycast adds GLB on floor and uploaded image on wall using expectedVersion zero`

- 전체 실행: 바닥 GLB 단계는 진행됐으나 회화 벽 클릭 후 offset이 기대4m 대신 초기값6m에 머무름.
- 단독 재실행: 더 앞선 바닥 클릭에서 xM이 기대3m 대신 초기값6m에 머무름.
- 임의 대기/sleep, 기대값 완화, 테스트 skip, UI/카메라/입력 코드 수정은 하지 않음.
- A의 선택 로직은 비동기 lock.acquire 후 draft를 설정한다. 테스트의 선택 직후 클릭과
  잠금/draft/캔버스 준비 시점의 관계가 검토 후보지만, 원인이 확정된 것은 아니다.
- Chrome에서 재현됐다는 결과만 기록한다. Edge와 같다고 가정하거나 환경 문제로 단정하지 않는다.

A 확인 요청:
1. 이 통합 브랜치와 실패 로그·두 캡처를 확인.
2. 카탈로그 선택 → lock granted → draft/캔버스 준비 → 실제 클릭의 순서를 trace로 비교.
3. fixture 기반 3D 신규 배치 시나리오를 Chrome/Edge에서 재현하고 기능 문제인지 테스트 준비 조건 문제인지 구분.
4. 필요한 수정은 A의 별도 브랜치에서 관련 검사와 함께 제출. 공통 계약/서버 잠금을 완화하지 않음.

첫 실패 HTML report/trace는 /private/tmp/maru-stage3-browser-report 및
/private/tmp/maru-stage3-browser-artifacts에 있다. 재실행 trace는
/private/tmp/maru-stage3-browser-rerun-artifacts에 있다.
공유 가능한 로그·캡처는 docs/test-results/stage3에 커밋한다.

## 보존 및 다음 단계

원본 B worktree는 시작 때의 branch/HEAD/status/binary diff/미커밋 파일17개 SHA-256을 비교해 보존 여부를 확인했다.
기존 브랜치 삭제/강제 push/이력 재작성, develop/main 병합, AWS 작업은 하지 않았다.
추가 변경은 이 보고서와 검증 출력뿐이다.

A 프론트는 통합됐고 필수 기본 명령과 백엔드 검사는 통과했지만,
3D 신규 클릭 배치 E2E는 실패가 남아 있으므로 프론트 전체 검증 완료/서비스 완료로 판정하지 않는다.
실제 서버 연동 전 A의 위 시나리오 점검이 필요하다.
기존 공유 계약 공백·로그인429 정책·실 S3 및 P1 미완료도 그대로 남아 있다.

지금 사용자가 직접 수행할 설치나 AWS 콘솔 작업은 없다. A에게 위 실패 증거와 검토 요청을 전달할 수 있다.
실제 API/WebSocket 연동은 다음 단계의 별도 지시 전까지 진행하지 않는다.
