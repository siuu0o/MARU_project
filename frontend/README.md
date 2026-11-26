# MARU — React + TypeScript + Vite

> 2026-11-21: 실제 두 계정·두 context의 잠금·preview·저장·자동 재접속·충돌 UI 검사는 [Day 8 협업 결과](docs/TEAM_A_DAY8_WS_COLLABORATION.md)와 `npm run test:e2e:ws:server`를 확인하세요. HTTP/WS mock·fixture transport 없이 검사했으며 실제 기기 2대 검증과 구분합니다.

> 2026-11-21: 실제 React 3D·FastAPI·잠금·충돌 UI 검증은 [Day 8 3D 결과](docs/TEAM_A_DAY8_3D_SERVER.md)와 `npm run test:e2e:3d:server`를 확인하세요. 실제 PNG/GLB 바이트를 사용하는 loopback 저장소 검사이며 실제 S3 검증과 구분합니다.

> 2026-11-21: `feature/b-day8-integration` 기준의 **2D 실제 FastAPI 연동 검사**는 [Day 8 2D 결과](docs/TEAM_A_DAY8_2D_SERVER.md)를 확인하세요. `npm run test:e2e:2d:server`로 2D만 검사합니다. 3D·전체 협업·실제 S3 검증과 구분합니다.

## 현재 실행 경로: 공통 계약 v3 프론트엔드 (2026-11-21)

`App.tsx`는 React Router/Query 기반 v3 화면을 실행합니다. `src/styles.css`의 기존 디자인을 재사용하며 `templates.ts`, `legacy-controller.ts`, `api.ts`, `types.ts`는 이전 구현 기록으로 보존합니다. 새 화면은 레거시 컨트롤러, workspace API, localStorage 데모 계정·배치·실험 수치를 사용하지 않습니다. 아래의 이전 구현 설명과 실행 결과를 구분하세요.

현재 개발 기준은 사용자 요청에 따라 Node **24.22.3 / npm 11.19.1**로 통일했습니다. 루트와 `frontend/.nvmrc`가 같은 버전을 지정하며 `package.json`에도 Node24 요구 범위를 명시했습니다. 구현 현황, 환경 전환, 최신 테스트 결과와 남은 문제는 [통합 결과 보고서](docs/TEAM_A_RESULTS.md)에서 확인할 수 있습니다.

```powershell
cd frontend
npm ci
npm run dev
```

v3 서버는 `backend` 폴더에서 `uvicorn app.main:app`으로 실행합니다. DB migration과 환경 설정은 `../docs/B_CONTINUATION_REVIEW.md`를 따르세요. `.env.example`의 `MARU_API_PROXY_TARGET`으로 로컬 서버를 지정합니다. 프론트는 같은 origin의 `/api`, `/ws`만 사용하며 배포 프록시도 두 경로를 전달해야 합니다. 실제 B 서버의 인증·편집·협업은 로컬 통합 검사로 확인하며, 실제 S3·AWS·외부 두 기기 HTTPS/WSS 검증은 남아 있습니다. 최신 범위·실행 명령·배포 후 공동 절차는 [Day 10 인수인계](docs/TEAM_A_DAY10.md)를 확인하세요.

```powershell
npm run typecheck
npm run build
npm test
npm run test:e2e
npm run test:e2e:auth
npm run test:e2e:integration
python scripts/generate-contracts.py
python scripts/check-browser-contracts.py
```

- 코드 생성/계약 검사 Python에는 `PyYAML`, `jsonschema`가 필요합니다. 현재 Anaconda Python에서 검증했습니다. 생성 결과를 직접 편집하지 마세요.
- 브라우저 테스트는 로컬4178 포트를 사용하며 기본 브라우저는 설치된 Microsoft Edge입니다. 환경변수 `MARU_BROWSER_CHANNEL=chrome`으로 Chrome을 선택할 수 있습니다(PowerShell: `$env:MARU_BROWSER_CHANNEL='chrome'`). `npm run test:e2e -- --grep '3D raycast'`로 즉시/지연 잠금과 준비 전 클릭 회귀 검사를 실행할 수 있습니다. test-only fixture transport를 사용하며 운영 빌드에는 포함되지 않습니다.
- `test:e2e:auth`는 mock 없이 실제 B 앱·인증 검사·Alembic으로 마이그레이션한 임시 DB와 Vite를4180/4181 포트에서 실행합니다. B 의존성이 설치된 루트 `.venv`가 필요하며 다른 Python은 `PYTHON` 환경변수로 지정합니다. 실제 사용자 DB·S3는 사용하지 않습니다. 가입·로그인 전 CSRF 조회가 없고, 보호 요청에는 CSRF가 적용되는지 검사합니다.
- 기준 ZIP 원본은 `../.team-reference/MARU_v3_team_contract/`에 보존했습니다. 다른 팀원과 연동할 때 `src/lib/api/generated/source-hashes.json`을 비교하세요.
- `test:e2e:integration`은 4180/4181 포트에서 실제 B 앱·임시 DB·WS와 loopback 파일 저장소 대역으로 편집·협업·권한·공개 소개를 검사합니다. 실제 AWS 서명·IAM 검사가 아닙니다. `auth`와 동시에 실행하지 마세요. WebGL 브라우저 검사와 빌드도 이 환경에서는 순차 실행을 권장합니다.
- `test:e2e:deployed`는 B의 실제 HTTPS origin을 `MARU_DEPLOYED_BASE_URL`로 지정한 뒤 실행하는 읽기 전용 배포 검사입니다. 인증·S3·WSS·외부 기기 2대 수용 검사는 별도로 진행합니다.
- 작업 범위·순서: [TEAM_A_PLAN.md](docs/TEAM_A_PLAN.md), 실제 결과·미완료: [TEAM_A_RESULTS.md](docs/TEAM_A_RESULTS.md), B 연동 체크: [TEAM_A_INTEGRATION.md](docs/TEAM_A_INTEGRATION.md).

## 이전 구현 기록

기존 MARU 데모의 화면과 스타일을 보존하면서 **React TSX**로 전환한 버전입니다.

## 실행
```bash
npm install
npm run dev
```

## 타입 검사 및 빌드
```bash
npm run typecheck
npm run build
```

프로젝트는 GitHub 저장소의 `frontend/`에 넣어주세요. 현재 MARU 아이보리·브라운 테마와 4열 2:3 전시 포스터 레이아웃을 유지합니다.

이 저장소에서는 `MARU_React_TypeScript.zip`의 내용을 `frontend/`에 반영했습니다. Node.js 24 환경에서 `frontend/`로 이동해 실행하세요. 잠금 파일 기준 설치는 `npm ci`, 린트 검사는 `npm run lint`로 실행합니다.

ZIP의 의존성 버전 범위를 사용하며 기존 프로젝트의 Oxlint와 Node.js 타입 의존성은 유지합니다. `main.tsx`의 사용하지 않는 React 기본 import는 엄격한 타입 검사를 통과하도록 제거했습니다. `.gitignore`에는 기존 개발 환경 설정과 ZIP의 제외 규칙을 함께 반영했습니다.

## 주요 파일
- `src/App.tsx` / `src/main.tsx` — 타입을 지정한 React 컴포넌트 및 진입점
- `src/templates.ts` — 기존 HTML 화면 템플릿 문자열
- `src/legacy-controller.ts` — 기존 기능(API 저장, 로컬 캐시, 이벤트, 편집, 비교분석)의 임시 호환 로직
- `src/types.ts` — 전시, 참여자 권한, 시안, 작품, 실험 설정의 TypeScript 자료형
- `src/styles.css` — MARU 디자인
- `vite.config.ts` / `tsconfig.json` — Vite·TypeScript 설정

## 주의: TypeScript 전환 범위
JS/JSX 소스 파일은 모두 `.ts`/`.tsx`로 옮겼지만, **기존 컨트롤러는 여전히 DOM을 직접 조작하는 레거시 코드**입니다. 이 파일에는 `// @ts-nocheck`가 적용되어 있으므로 아직 정적 타입 검사 대상이 아닙니다. React 컴포넌트와 신규 타입 모델은 엄격한 TypeScript 검사 대상입니다. 따라서 이것은 기존 데모를 보존한 *1차 변환본*이며, 완전한 타입 안전 React 네이티브 코드로 재작성한 것은 아닙니다.

데모 로그인/권한과 시뮬레이션은 프론트엔드 시연용이며 실제 인증이나 검증된 예측 기능을 제공하지 않습니다.

FastAPI 백엔드와 연결되어 전시·작품 배치·설정을 서버에 저장하고 복원합니다. 백엔드를 먼저 실행하세요. 개발 프록시, 배포 환경변수, 저장·충돌 처리 방법은 루트 [README](../README.md)를 참고하세요.

- `src/api.ts` — API 연결, 서버 저장·복원, 로컬 미전송 데이터 보관 및 재시도
- `tests/api.test.mjs` — 저장·복원·충돌·재시도 검증 (`node --test tests/api.test.mjs`)
- `tests/integration.mjs` — 실제 Vite 프록시·FastAPI·SQLite 통합 검증 (`node tests/integration.mjs`)
