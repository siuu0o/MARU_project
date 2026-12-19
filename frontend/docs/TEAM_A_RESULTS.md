> **2026-11-29 최신 UI:** [작품 메뉴·사이드바](TEAM_A_CATALOG_SIDEBAR_RESULTS.md). 이전 구현: [P2 진행 결과·관리 동선](TEAM_A_P2_RESULTS.md), [Day11~15 결과](TEAM_A_DAY11_15_RESULTS.md). Windows 복구 수정 통합 후 backend 178 passed / 2 xfailed. 아래는 과거 실행 이력이며 P1 미구현/미검증 문장은 현재 결과와 구분한다. P2 전체 완료나 EC2 최신 배포 완료를 뜻하지 않는다.

# 팀원 A 작업 결과 · 2026-11-18 (Asia/Seoul)

> **2026-11-21 후속 작업:** 실제 B 서버 편집·협업 연동, 실제 초대 URL 수정, 공개 소개·동의 안내와 Day 10 배포 확인 절차는 [TEAM_A_DAY10.md](TEAM_A_DAY10.md)를 우선 확인한다. 아래는 11월 18일의 실행 이력이며, 당시의 ‘실서버 편집 미검증’ 상태는 후속 로컬 통합 결과와 구분한다. 실제 AWS·외부 2기기 검증은 계속 미완료다.

상태: **Node24 전환·P0 프론트 구현·A/B 소스 병합·백엔드 테스트 및 실제 B 서버 인증 흐름 회귀 검증 완료 / 편집 전체 흐름·S3·외부2기기·AWS 수용 검증 미완료**. 이 문서에 최초 구현, 버전 전환, 팀 B 변경 가져오기와 CSRF 수정 결과를 통합했다. 서비스 출시 판정이나 전체 AT 통과를 의미하지 않는다. P1은 P0 실서버 안정화 이후 진행한다.

기준: `.team-reference/MARU_v3_team_contract/README.md`, `MARU_MASTER_PLAN_v3.md`, `AGENTS.md`, 세 계약 및 고정 fixture. 추출한 모든 파일은 ZIP과 바이트 단위 동일함을 확인했다. 공통 계약·fixture 원본 변경 없음. 백엔드·인프라는 B 원격 변경만 병합했으며 A가 수동 수정하지 않았다. AWS 리소스 변경 없음. 기존 작업 트리의 사용자 변경을 보존했다.

## 3D 신규 클릭 배치 E2E 비동기 대기 수정

브랜치 **`fix/a-3d-placement-readiness`**, 기준 `6c8547b`. B의 `origin/feature/b-day8-integration`(`a4a7e10`)에서 보고한 GLB/회화 신규 배치 테스트를 검토했다. 양쪽의 관련 프론트 소스·백엔드·계약이 동일함을 확인했다. 이 수정은 **테스트와 테스트 설정에 한정**되며 `frontend/src/**`, B 서버·잠금 정책, 공통 계약·fixture와 의존성 버전은 변경하지 않았다.

확인한 순서:

1. 카탈로그 클릭 → `select()`가 기존 선택을 취소하고 busy 설정 → WS `lock.acquire`를 비동기로 기다린다.
2. `lock.granted` 수신 → client에 lease 보관 → 현재 scene에서 신규 draft 생성(기본x/offset6m) → 선택 표시와 속성 입력 활성화.
3. 그 다음 캔버스 클릭 → draft 갱신·preview → 명시적 저장 시 잠금 토큰과 `expectedVersion=0`으로 PUT.

기존 E2E는1번의 DOM 클릭만 기다린 뒤 바로 캔버스를 눌렀다. Playwright의 `click()` 완료는 비동기 `acquire()` 완료를 뜻하지 않는다. 잠금 전 클릭은 제품에서 올바르게 무시되며, 나중에 만들어진 draft는 초기6m가 된다. 기존 assertion의 polling은 이미 유실된 클릭을 다시 실행하지 않으므로 기대3m/4m에 도달하지 않는다.

재현과 판단:

- Windows Chrome에서 원래 무지연 테스트는5/5 통과했다. 따라서 B의 Mac 환경에서 나온 자연 실패를 이 환경에서도 항상 재현했다고 단정하지 않는다.
- **잠금 응답만750ms 늦춘 수정 전 테스트는 기대3m 대신6m로 실패**했다. B가 보고한 초기값 유지 현상과 같은 증상을 재현했다.
- 테스트가 카탈로그의 선택 상태·활성화, 해당 속성 입력의 활성화·초기값을 기다린 뒤 클릭하도록 바꾸자 즉시/지연 응답 모두 통과했다. 재현 실험에서는 **테스트의 준비 상태 대기 누락**이 원인이며, 준비 후 클릭을 잃는 제품 오류는 관찰하지 못했다.
- 앱 좌표 계산·카메라·R3F 렌더링이나 잠금 획득 코드를 추측해서 바꾸지 않았다. Mac의 모든 GPU/프레임 타이밍 문제까지 배제한 결과는 아니다. B는 같은 수정 테스트를 Mac에서 재실행할 수 있다.

최소 수정과 회귀 검사:

- `editor3d-helpers.ts`: 선택 후 draft 준비 상태를 assertion으로 기다린다. 고정 sleep, 기대 좌표 완화, 테스트 skip, 무조건 재클릭은 사용하지 않는다.
- 원래 GLB+업로드 회화 시나리오는0ms/750ms 응답 두 조건을 검사한다.750ms는 mock 서버 지연 입력이며 클라이언트 대기 시간이 아니다. 바닥x/z와 벽offset의 기존 좌표 정밀도 및 신규 배치 `expectedVersion=0` 검증을 유지한다.
- `placement-readiness.spec.ts`: 수동 Promise gate로 잠금 응답을 보류하고, 준비 전 클릭이 저장되거나 나중에 자동 재생되지 않는지 확인한다. grant 후 입력이 초기6m로 준비되면 새 클릭으로3m 갱신·정상 저장하는지 검사한다.
- `playwright.config.ts`: `MARU_BROWSER_CHANNEL`로 Chrome/Edge 선택 가능. 기본 Edge는 유지한다.
- 반복 실행에서 자동 재생성된 기존 캡처·traffic 파일은 제품 수정 범위가 아니므로 이전 커밋 내용으로 보존했다. 로컬 재현 trace/실패 캡처는 gitignore된 `docs/test-results/raycast-*` 폴더에 남는다.

검증 환경: Windows, Node24.22.3/npm11.19.1, **Chrome157.0.8103.79**, **Edge157.0.4341.60**, headless/software WebGL. 실제 mouse click과 기존 raycaster를 사용한다.

| 검사 | 실제 결과 |
|---|---|
| `npm ci` / `npm run typecheck` / `npm run build` | PASS, 빌드3.92초 |
| `npm test` | **14 passed** |
| Chrome 전체 fixture E2E | **10 passed**,29.0초 (즉시·지연·준비 전 클릭 포함) |
| Edge 전체 fixture E2E | **10 passed**,27.0초 |
| 지연 배치+수동 gate2종을 각5회 반복 (즉시 응답 변형 추가 전) | Chrome **10/10**, Edge **10/10** 통과 |
| backend pytest | **134 passed, 2 xfailed, 5 warnings**,16.32초. 기존 계약 공백 유지 |
| 공통 계약/fixture 검사 | **47 operation / 25 domain types PASS** |

Chrome에서 재실행: PowerShell `$env:MARU_BROWSER_CHANNEL='chrome'` 또는 macOS `MARU_BROWSER_CHANNEL=chrome npm run test:e2e -- --grep '3D raycast'`. 전체 E2E는 grep 옵션 없이 실행한다. `--repeat-each=5`를 붙이면 최종3개 raycast 시나리오를 각5회 실행한다. Edge는 `MARU_BROWSER_CHANNEL=msedge`를 사용한다. 이번 작업에서는 B가 진행 중인 실제 백엔드 회원가입·로그인 검증을 변경하지 않았다.

## 가입·로그인 CSRF 흐름 수정 · 최신 검증

수정 브랜치: **`fix/a-auth-csrf-flow`**, 기준 커밋 `50e1528` (A/B 통합 결과). 모든 쓰기에 선행 CSRF를 요구한 기존 client와 비로그인 CSRF를 항상 성공시킨 mock의 결합이 원인이었다. 실제 B 서버는 비로그인 CSRF 조회를401로 거절하므로 회원가입·로그인 요청 자체가 도달하지 못했다.

- 공통 OpenAPI의 operation별 필수 `X-CSRF-Token` 헤더 선언을 코드 생성에 반영했다. `generated/contract.ts`는 스크립트로만 재생성했으며 공통 계약·source-hashes는 바꾸지 않았다.
- 가입·로그인과 공개 동의 시작은 선행 CSRF 조회와 헤더 없이 호출한다. 전시 생성·배치 저장·로그아웃 등 계약상 보호 쓰기에만 CSRF를 조회·첨부한다.
- 가입·로그인·로그아웃 성공 시 client의 이전 CSRF 캐시를 폐기한다. 보호 요청의 토큰 조회가401이면 쓰기 요청을 전송하지 않고 오류를 전달한다.
- mock의 비로그인 CSRF 조회·보호 쓰기는401, 로그인 후 CSRF 누락·오류는403, 유효 토큰 쓰기는 성공으로 처리한다. 가입·로그인 시 세션과 토큰 상태도 갱신한다.
- B 인증 코드·검사·공통 계약은 변경하거나 완화하지 않았다. 현재 작업의 미커밋 루트 README와 기존 문서 삭제도 보존한다.

| 최신 실행 명령 | 결과 |
|---|---|
| `npm ci` → `npm run typecheck` → `npm run build` | PASS, 빌드4.09초 |
| `npm test` | **14 passed**, 익명 가입/로그인·CSRF401 시 쓰기 차단·세션 전환 캐시 폐기 포함 |
| `npm run test:e2e` | **8 passed**,27.0초. 강화된 mock과 기존 편집·협업 회귀 검사 |
| `npm run test:e2e:auth` | **2 passed**,20.9초. 실제 B FastAPI+임시 마이그레이션 DB+Vite+Edge, 인증 override/mock 없음 |
| backend `pytest -q -p no:cacheprovider` | **134 passed, 2 xfailed, 5 warnings**,27.76초. 기존 계약 공백 유지 |
| `scripts/check-browser-contracts.py` | **132 REST 교환 / 3개 캡처**의 요청·응답 계약 PASS |
| `tools/check_contracts.py` | **47 operation / 25 domain types / fixture PASS** |

실제 B 서버 회귀 시나리오:

1. 비로그인 CSRF 조회401 확인 → UI 가입201 → UI 로그인200. 두 인증 POST에 CSRF 헤더가 없고 그 사이 선행 CSRF 조회도 없는지 확인.
2. 첫 전시 생성에서 CSRF 조회200 → 보호 POST201, 로그아웃도 CSRF 포함200 → 다시 CSRF 조회401.
3. 기존 계정의 UI 직접 로그인200 → CSRF 누락/오류로 직접 보낸 전시 생성은 각각403 `CSRF_INVALID` → UI 전시 생성은 CSRF 포함201.

실서버 테스트는 기존 B 앱을 임시 DB로 실행할 뿐 서버 인증 의존성을 교체하지 않는다. 테스트용 이메일은 B의 기존 이메일 검증을 통과하는 합성 `@example.com` 주소를 사용한다. 토큰 값은 검증 로그에 저장하지 않고 헤더 존재 여부만 확인한다. 실제 S3 업로드나 외부 HTTPS/WSS 전체 검증을 의미하지 않는다. 이전 Node24 검증 수치들은 아래에 실행 이력으로 보존한다.

## 팀 B 변경 가져오기 및 병합 검증

사용자의 요청으로 `origin`을 fetch하고, A 결과 브랜치에서 **`feature/a-b-integration`**을 만들어 B 수정들을 일반 merge로 가져왔다. B의 제출용 `feature/b-handoff-review`가 최신 수정 통합본이 아니라는 인수인계 내용을 확인하고 다음 순서로 병합했다. B 코드를 수동 수정하거나 공통 계약을 변경하지 않았다.

| 가져온 원격 브랜치 | 원격 커밋 | 포함 내용 |
|---|---|---|
| `fix/b-ws-contract` | `e46b624` | 기존 B 개발 체인 + 최신 REST·WS 수정 |
| `fix/b-simulation-ticks` | `d7c3a4d` | 시뮬레이션 tick·점유·대기 수정 |
| `fix/b-storage-verification` | `f15a8f1` | SQLite WAL·마이그레이션·복구 검증 |
| `fix/b-export-verification` | `e346495` | 작품이 배치된 A/B 출력 검증 |
| `feature/b-handoff-review` | `cd7181e` | B 결과 보고서와 브랜치별 인수인계 |

충돌 없이 병합했으며 모든 원격 `feature/b-*`, `fix/b-*`가 통합 HEAD의 조상임을 확인했다. B 소스 병합 마지막 커밋은 `af6983a`다. A의 프론트 소스는 병합 과정에서 바뀌지 않았다. 현재 루트의 AGENTS·계획서·세 계약은 A의 ZIP 참조와 일치하며 계약 검사도 통과했다.

기존 미커밋 백엔드5개 파일은 **`stash@{0}`**에 보관했다. 보관 메시지는 `WIP local backend before team B integration 2026-11-18`, 객체 ID는 `29f431bda45a248a041110f1ffa0923e8bdac003`이다. 기존 workspace 구현인 `backend/main.py`, `requirements.txt`와 미추적 `.gitignore`, `requirements-dev.txt`, `test_api.py`가 포함된다. 새 B 구현을 덮어쓰지 않도록 자동 재적용하지 않았다. 루트 README 변경과 `frontend/docs/NODE24_MIGRATION.md` 삭제 상태는 그대로 유지했다.

병합 후 검증:

- 프론트 `npm run typecheck`, `npm run build` PASS, 빌드3.73초. Node24 환경과 기존 chunk 경고 유지.
- 백엔드 `pytest -q -p no:cacheprovider`: **134 passed, 2 xfailed, 5 warnings**,32.12초. Windows/Python3.12.10에서 실제 실행했다.
- `tools/check_contracts.py`: **47 operation / 25 domain types / fixture PASS**.
- xfail2개는 게스트 `finish/revoke`의 invalid-body422가 공통 계약 응답에 선언되지 않은 기존 공백이다. `docs/ADR/ADR-0001-contract-gaps-proposal.md`를 확인했으며 임의 수정하지 않았다.

가상환경에 pip가 없어 `ensurepip`로 복구했다. B의 원본 requirements 설치는 `RuntimeError: uvloop does not support Windows at the moment`로 실패했다. 원본 파일을 변경하지 않고 **uvloop만 제외한 임시 설치 목록**으로 동일 고정 버전들을 설치해 테스트했다. Windows에서는 Uvicorn의 기본 asyncio를 사용하며, 영구 requirements의 플랫폼 조건 반영은 B 담당 후속 사항이다. 테스트에는 `PYTHONUTF8=1`, `PYTHONDONTWRITEBYTECODE=1`, `AWS_EC2_METADATA_DISABLED=true`를 적용했고 임시 DB만 사용했다.

새 백엔드 실행 기준은 B 인수인계대로 **backend 폴더에서 `uvicorn app.main:app`**이다. DB 마이그레이션·운영 실행 절차는 `docs/B_CONTINUATION_REVIEW.md`를 참고한다. 이번 확인은 서버 테스트와 프론트 빌드이며 실제 브라우저–v3 서버 연동, 실제 S3·외부2기기·AWS 검증은 별도다.

## 현재 개발 환경과 Node24 전환

- **Node24.22.3 / npm11.19.1**. 사용자 요청에 따라 NVM으로 설치하고 기본 버전을 전환했다. 기존 Node22.23.2 설치는 유지했다.
- 루트와 `frontend/.nvmrc`를 `24.22.3`으로 통일했다. `frontend/package.json`에 `engines.node: >=24.22.3 <25`, `packageManager: npm@11.19.1`을 기록했다.
- lockfile의 모든 의존성 버전은 유지하고 root의 Node engine 메타데이터만 갱신했다. 이전/현재 버전 비교 결과 변경0건이다.
- npm11 정책에 맞춰 기존 빌드 도구 **esbuild@0.28.2만** 설치 스크립트 실행을 허용했다. `npm install-scripts ls`의 미검토 패키지는0개다.
- 테스트 로더는 `--loader` 대신 `--import`와 `node:module.register()`를 사용하도록 바꿨다. 앱·좌표·REST·WS 동작 코드는 Node 전환 과정에서 변경하지 않았다.
- 최초 Node22.23.2에서도 빌드·핵심9개·브라우저7개가 통과했다. 당시 빌드4.64초, 브라우저21.8초, 계약 캡처133건은 이전 실행 기록이다. 현재 결과는 아래 표의3.85초·21.2초·136건이다. REST 캡처 수는 실행 중 조회 횟수이며 전체47개 API의 실서버 검증 범위를 뜻하지 않는다.

환경 활성화와 실행:

```powershell
nvm install 24.22.3
nvm use 24.22.3
nvm reshim
node --version
npm --version
cd frontend
npm ci
npm run dev
```

NVM 설치 과정의 다운로드 검증과 설치가 정상 완료됐다. 허용된 확장 권한 환경에서 기본 `node`/`npm` 명령은 `v24.22.3`/`11.19.1`을 반환하며, 별도 Node 경로를 PATH에 덧붙이지 않고 재검증했다. Codex의 제한된 sandbox 안에서는 NVM이 신뢰 정보를 확인하지 못해 `NVM4306`을 반환할 수 있다. 같은 명령은 제한 밖에서 정상 실행됐으며 Node 호환성 문제와 구분한다.

## 단계별 결과

| 단계 | 구현한 프론트 기능 | 실제 검증 | 남은 연동 |
|---|---|---|---|
| 1 기반 | React Router/Query, 기존 스타일 재사용, 코드 생성 타입 25개/API 47개, 쿠키/CSRF/오류 client | 계약 checker PASS, 원본/React 홈 캡처, typecheck/build | B와 source-hashes 비교 |
| 2 M01/02/05/06/10 | 비밀번호 가입·로그인·로그아웃, 실측 전시 생성, 시안 생성/복제/삭제, 전시 설명·최종안·공개 전환, 참여자 권한·초대 링크/수락, signed PUT→complete→작품 등록 | Edge 가입→로그인→초대→생성, A/B 독립성, 이미지 업로드 흐름, 업로드 헤더 단위 검사 PASS | 실제 인증/권한/초대 수명/S3/파일 검증·영속성 |
| 3 M04/07 | 미터 좌표 Konva, 팬/줌, 벽면 마커·조각 footprint, 선택·드래그·속성·저장·배치 삭제, 전시 공통 벽/문 form, 출입구 표시 | 변환/경계/문 겹침 검사, 409 거절 시 입력 보존, A/B 다른 좌표 PASS | 모든 시안 wall 참조 검사·서버 충돌 검증 |
| 4 M08 | R3F OrbitControls, 문 개구부, 실제 이미지/GLB, GLB 크기 정규화·접지, 벽/바닥 raycast 신규 배치, hover 유효성 색상, inspector 높이·크기·회전 | Edge GLB 바닥 클릭·이미지 벽 클릭 신규 expectedVersion0, 3D 편집→2D 동일값, 렌더링 캡처 PASS | 실제 S3 URL 만료/파일 검증·다양한 GLB·실기기 성능 |
| 5 M09 | 작품 단위 acquire/renew/release, 만료 취소, presence/preview, 10Hz 제한, REST만 저장, 버전 갱신/재조회, 단절 초안 폐기·백오프 재접속 | 2개 Edge context 경쟁, 단절/재접속·초안 폐기·서버 좌표 복원, WS 단위 검사 PASS | 실제 B WS hub·DB transaction·권한 회수·외부 2기기 HTTPS/WSS |

기존 `styles.css`의 브랜드·아이보리/브라운·패널·홈/내비게이션/편집 흐름을 유지했다. 기존 레거시 파일은 보존하되 새 App에서 실행하지 않는다. 기존 localStorage 데이터를 자동으로 계정 데이터로 전송하지 않는다. 시뮬레이션·결과·출력 및 공개 관람의 미구현 부분은 명시적으로 미제공 안내를 표시한다.

## 실행 명령과 결과

별도 표기 없는 명령은 `frontend`에서 **Node24.22.3 / npm11.19.1**로 실행했다. esbuild 설치 스크립트 설정 후 `npm ci`, 빌드, 핵심 테스트도 다시 통과했다.

| 명령 | 결과 |
|---|---|
| `npm ci` | PASS, lockfile 기준148개 설치, npm11 설정 반영 후 재설치도 PASS |
| `npm run typecheck` | PASS, strict TS |
| `npm run build` | PASS, 최종 Vite 빌드3.85초 |
| `npm test` | **9 passed**: 좌표·문/경계·REST·S3 헤더·WS 동기화/경쟁/재연결 |
| `npm run test:e2e` | **7 passed**,21.2초, 설치된 Microsoft Edge/headless + 실제 WebGL(software renderer) |
| `node --test tests/api.test.mjs` | 기존 저장 client **6 passed** |
| `node tests/integration.mjs` | 실제 Vite proxy→FastAPI→임시 SQLite, 저장·재조회·충돌 PASS. 기존 workspace 경로 검증 |
| Anaconda Python `scripts/check-browser-contracts.py` | **136 REST 교환**,3개 브라우저 시나리오의 요청/응답 Schema PASS |
| Anaconda Python `../.team-reference/MARU_v3_team_contract/tools/check_contracts.py` | **47 operation,25 domain types**, JSON/PNG/GLB fixture PASS |
| `.venv/Scripts/python.exe -B -m unittest backend.test_api -v` (루트, B 병합 전) | 기존 workspace 테스트 **4 passed**. 해당 미커밋 구현은 현재 stash에 보관 |
| backend 폴더에서 `../.venv/Scripts/python.exe -m pytest -q -p no:cacheprovider` | B 병합 후 **134 passed, 2 xfailed**. 기존 pytest 미설치 문제는 환경 설치로 해결 |
| `npm run lint` | exit0, 기존 레거시 및 일부 신규 모듈의 fast-refresh/effect 경고 있음 |
| ZIP 파일 바이트 비교 | 전체 추출 원본 불변 PASS |
| lockfile 의존성 버전 비교 | Node 전환 전후 변경0건 PASS |

최초 Node22 검증 시에는 기본 shim이 미설치24를 가리켜 설치된22의 경로를 지정했다. 최초 build의 Windows sandbox 상위 디렉터리 읽기 제한도 허용된 확장 권한에서 해결했다. 현재24 환경의 의존성 설치·빌드·Edge/Vite 검증 역시 허용된 권한에서 수행했다. 권한 거절로 남은 미실행 프론트 검사는 없다.

팀 B 변경을 가져오기 전, 기존 workspace 백엔드에서 확인했던 결과:

```text
GET /api/healthz                 404
GET /api/auth/me                 404
GET /api/layouts/lay-A/scene      404
```

위404는 B 병합 전의 기록이다. 현재는 B의 v3 소스를 가져왔고 해당 서버 테스트가 통과했지만, 프론트와 실제 v3 서버의 브라우저 연동은 아직 별도 검증해야 한다. 기존 Vite→FastAPI→SQLite 통합 성공도 v3 연동 완료를 뜻하지 않는다. 운영 코드에서 mock으로 자동 대체하지 않는다. 앞서 수행한7개 브라우저 검사는 **test-only contract fixture transport**를 사용했고, 실제 S3·비밀번호 해시·DB 잠금·AWS 영속성을 검증한 것은 아니다. 브라우저2 context는 외부 실제 기기2대 AT-20을 대신하지 않는다. 이미지/GLB 클릭 배치는 실제 렌더러·raycaster를 사용했다.

## 증거

- [원본 정적 홈](test-results/baseline-home-static.png): ZIP의 원본 templates/styles를 렌더링한 기준 캡처. 레거시 동작까지 검증한 캡처는 아니다.
- [React 홈](test-results/react-home.png), [2D 편집](test-results/editor-2d.png), [3D 편집](test-results/editor-3d.png).
- `test-results/contract-auth-traffic.json`, `contract-editor-traffic.json`, `contract-upload-raycast-traffic.json`: **합성 테스트 계정/토큰만** 포함한다. 운영 개인정보·실제 자격증명이 아니다.
- `test-results/playwright-report/index.html`: 로컬 브라우저 결과(자동 생성·gitignore).

초기 브라우저 mock이 `/src/lib/api/...`까지 가로채던 테스트 설정, 3D HTML overlay 정리 오류, 3D 클릭 소수 좌표가 input step 검증에 막히던 실제 결함을 수정한 뒤 전체 검사를 재실행했다. 소수 좌표는 강제 반올림하지 않고 `step=any`로 유지한다. 선택 시안은 URL에 보관하여 새로고침/2D↔3D 전환에도 유지한다.

## 수정·추가 경로

- 변경: `frontend/src/App.tsx`, `frontend/package.json`, `package-lock.json`, `vite.config.ts`, `.gitignore`, `.env.example`, `README.md`.
- 추가: `.nvmrc`, `playwright.config.ts`, `src/v3.css`, `src/components/ui.tsx`, `src/pages/HomePage.tsx`, `src/pages/ExhibitionPage.tsx`.
- 추가: `src/lib/api/client.ts`, **스크립트로 생성한** `src/lib/api/generated/{contract.ts,source-hashes.json}`.
- 추가: `src/features/editor2d/{coordinates.ts,EditorWorkspace.tsx,PlanCanvas.tsx,GeometryEditor.tsx}`, `src/features/editor3d/Editor3D.tsx`, `src/features/collaboration/client.ts`.
- 추가: `scripts/{generate-contracts.py,check-browser-contracts.py}`, `tests/v3/**`(Node24 로더 등록 파일 `register.mjs` 포함), `docs/TEAM_A_*.md`, `docs/test-results/**`.
- Node24 전환: 루트와 `frontend/.nvmrc`, `frontend/package.json`, `package-lock.json`, `frontend/README.md`를 갱신했다. `NODE24_MIGRATION.md`의 상세 결과는 이 보고서에 통합하고 기존 경로에는 안내를 남겼다.
- 추가: 루트 `.team-reference/`에 ZIP 원본 보존. 기존 `templates.ts/styles.css/legacy-controller.ts/api.ts/types.ts` 및 기존 테스트는 이번 작업에서 수정하지 않았다.
- 루트 Python `.gitignore`의 `lib/`가 신규 API 소스를 숨기는 문제가 있어 **frontend/.gitignore만** 예외 처리했다. 코드 생성 결과와 client가 Git에 포함될 수 있음을 확인했다.

루트 README·backend 파일 등 작업 시작 전에 있던 변경은 이번 A 작업의 변경 목록에 포함하지 않는다. 재현에 필요한 기존 프론트 기반 파일과 원본 계약 참조를 포함하며, backend·infra·루트 README의 기존 변경은 커밋에서 제외했다. 실제 서버 통합은 여전히 미완료다.

## 브랜치와 커밋

| 작업 | 브랜치 | 커밋 |
|---|---|---|
| P0 프론트 구현·fixture 검증 | `feature/a-p0-editor` | `798a45e` |
| Node24 통일·재검증 | `feature/a-node24` | `bcc6843` |
| 결과 문서 통합 | `feature/a-results-summary` | `0a15844` |
| B 수정 브랜치 병합 | `feature/a-b-integration` | B 소스 병합 HEAD `af6983a` |

기능 브랜치는 이전 작업에서 순서대로 분기했다. 원격 push, develop/main merge는 수행하지 않았다.

## 남은 문제와 다음 순서

1. 팀원 B의 v3 서버 연결 → AT01–12 실제 인증·저장·파일·잠금 검증 → 외부 2기기 HTTPS/WSS(AT20)·재시작/복구(AT19). 연동 항목은 [TEAM_A_INTEGRATION.md](TEAM_A_INTEGRATION.md).
2. 실제 P0 게이트 안정화 후 M03 도면 인식 후보 보정 → M11 시뮬레이션/진행/결과 → M12/13 비회원 명시 동의/WASD/로그/철회 → M14 출력. 현재 P1 구현·성능 측정·CSV/JSON 출력은 미완료다.
3. `npm audit`은 기존 Vite의 picomatch/fdir/tinyglobby 경로에 **high4건**을 보고했다(GHSA-fc5q-39xc-vjpf). 자동 제안에 Vite major 변경이 있어 강제 수정하지 않았다. 의존성 호환성 기준을 유지하면서 별도 확인 필요.
4. 빌드 chunk 경고: 앱 약690.5KB, 3D 동적 chunk 약1,023.8KB(압축 전). 실제 기기의 로딩 시간/메모리/성능은 미측정이다. 원본 CSS에 이미지가 포함되어 CSS는169.2KB다.
5. 백엔드 pytest는 이제 실행 가능하며134개가 통과했다. 다만 계약 공백 관련 xfail2개와 실제 화면–서버/AWS 수용 검증이 남아 있어 전체 서비스 완료로 판정하지 않는다. 계약 공백은 양측 승인 전 임의 수정하지 않는다.

AWS 리소스를 생성/변경하거나 S3 실제 업로드를 실행하지 않았으므로 **이번 A 작업으로 AWS 비용 변화 없음**.
