# 팀원 A 작업 결과 · 2026-11-18 (Asia/Seoul)

아래 표는 최초 Node22.23.2 검증 기록이다. 이후 사용자의 요청으로 **Node24.22.3/npm11.19.1로 전환하고 재설치·빌드·테스트를 재수행했다.** 현재 환경과 재검증 결과는 [NODE24_MIGRATION.md](NODE24_MIGRATION.md)를 참고한다.

상태: **P0 프론트 구현 + 계약 fixture 검증 완료 / 실제 v3 백엔드 통합 미완료**. 서비스 출시 판정이나 전체 AT 통과를 의미하지 않는다. P1은 P0 실서버 안정화 이후 진행한다.

기준: `.team-reference/MARU_v3_team_contract/README.md`, `MARU_MASTER_PLAN_v3.md`, `AGENTS.md`, 세 계약 및 고정 fixture. 추출한 모든 파일은 ZIP과 바이트 단위 동일함을 확인했다. 공통 계약 변경 없음. 백엔드·인프라·AWS·공유 계약·fixture 원본 수정 없음. 기존 작업 트리의 사용자 변경을 되돌리지 않았다.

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

작업 디렉터리 `frontend`, Node22.23.2/npm(동일 설치 디렉터리). 기본 Node shim은 미설치24를 가리켜 PATH에 설치된22.23.2를 지정했다. `frontend/.nvmrc` 추가.

| 명령 | 결과 |
|---|---|
| `npm ci` | PASS, lockfile 기준 148 packages 설치 |
| `npm run typecheck` | PASS, strict TS |
| `npm run build` | PASS, 최종 Vite 빌드 4.64s |
| `npm test` | **9 passed**: 좌표·문/경계·REST·S3 헤더·WS 동기화/경쟁/재연결 |
| `npm run test:e2e` | **7 passed**, 최종 21.8s, 설치된 Microsoft Edge/headless + 실제 WebGL(software renderer) |
| Anaconda Python `scripts/check-browser-contracts.py` | **133 REST 교환**, 3개 브라우저 시나리오의 요청/응답 Schema PASS |
| Anaconda Python `../.team-reference/MARU_v3_team_contract/tools/check_contracts.py` | **47 operation,25 domain types**, JSON/PNG/GLB fixture PASS |
| `.venv/Scripts/python.exe -B -m unittest backend.test_api -v` (루트) | 기존 workspace 백엔드 테스트 **4 passed**, v3 검증은 아님 |
| `.venv/Scripts/python.exe -B -m pytest -q -p no:cacheprovider backend/test_api.py` | **미통과**: 현재 venv에 pytest 없음. Anaconda에는 FastAPI가 없어 수집 실패. B 환경/테스트 gate 해결 필요 |
| `npm run lint` | exit0, 기존 레거시 및 일부 신규 모듈의 fast-refresh/effect 경고 있음 |

최초 build는 Windows sandbox의 상위 디렉터리 읽기 제한으로 실패하여 허용된 확장 권한에서 검증했다. 의존성 조회/설치 및 Edge/Vite 실행도 허용된 권한으로 수행했다. 권한 거절로 남은 미실행 프론트 검사는 없다.

실제 백엔드 TestClient smoke:

```text
GET /api/healthz                 404
GET /api/auth/me                 404
GET /api/layouts/lay-A/scene      404
```

따라서 현재 workspace 서버만 실행하면 새 v3 UI의 가입·저장 기능은 사용할 수 없다. 운영 코드에서 mock으로 자동 대체하지 않는다. 위 7개 브라우저 검사는 **test-only contract fixture transport**를 사용했고, SQLite·실제 S3·실제 비밀번호 해시·실제 DB 잠금·AWS 영속성을 검증한 것은 아니다. 브라우저 2 context는 외부 실제 기기 2대 AT-20을 대신하지 않는다. 이미지/GLB 클릭 배치는 실제 렌더러·raycaster를 사용했다.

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
- 추가: `scripts/{generate-contracts.py,check-browser-contracts.py}`, `tests/v3/**`, `docs/TEAM_A_*.md`, `docs/test-results/**`.
- 추가: 루트 `.team-reference/`에 ZIP 원본 보존. 기존 `templates.ts/styles.css/legacy-controller.ts/api.ts/types.ts` 및 기존 테스트는 이번 작업에서 수정하지 않았다.
- 루트 Python `.gitignore`의 `lib/`가 신규 API 소스를 숨기는 문제가 있어 **frontend/.gitignore만** 예외 처리했다. 코드 생성 결과와 client가 Git에 포함될 수 있음을 확인했다.

루트 README·backend 파일 등 작업 시작 전에 있던 변경은 이번 A 작업의 변경 목록에 포함하지 않는다. 최초 구현 시 브랜치 변경/커밋은 하지 않았다. 이후 사용자의 기능별 브랜치·필요 시 커밋 지시에 따라 `feature/a-p0-editor`에서 P0 프론트 전환을 정리한다. 재현에 필요한 기존 프론트 기반 파일과 원본 계약 참조를 포함하며, backend·infra·루트 README의 기존 변경은 제외한다. 실제 서버 통합은 여전히 미완료이며 push/merge는 하지 않는다.

## 남은 문제와 다음 순서

1. 팀원 B의 v3 서버 연결 → AT01–12 실제 인증·저장·파일·잠금 검증 → 외부 2기기 HTTPS/WSS(AT20)·재시작/복구(AT19). 연동 항목은 [TEAM_A_INTEGRATION.md](TEAM_A_INTEGRATION.md).
2. 실제 P0 게이트 안정화 후 M03 도면 인식 후보 보정 → M11 시뮬레이션/진행/결과 → M12/13 비회원 명시 동의/WASD/로그/철회 → M14 출력. 현재 P1 구현·성능 측정·CSV/JSON 출력은 미완료다.
3. `npm audit`은 기존 Vite의 picomatch/fdir/tinyglobby 경로에 **high4건**을 보고했다(GHSA-fc5q-39xc-vjpf). 자동 제안에 Vite major 변경이 있어 강제 수정하지 않았다. 의존성 호환성 기준을 유지하면서 별도 확인 필요.
4. 빌드 chunk 경고: 앱 약690.5KB, 3D 동적 chunk 약1,023.8KB(압축 전). 실제 기기의 로딩 시간/메모리/성능은 미측정이다. 원본 CSS에 이미지가 포함되어 CSS는169.2KB다.
5. 전체 서비스 완료/공통 PR gate(`pytest -q` 포함)는 아직 충족하지 않았다. 새 계약 변경은 현재 P0 구현에 필요하지 않다.

AWS 리소스를 생성/변경하거나 S3 실제 업로드를 실행하지 않았으므로 **이번 A 작업으로 AWS 비용 변화 없음**.
