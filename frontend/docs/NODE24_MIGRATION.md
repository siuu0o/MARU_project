# Node 24 전환 및 재검증 · 2026-11-18

브랜치: `feature/a-node24` (기준 `798a45e`, `feature/a-p0-editor`에서 분기).

사용자가 Node24로 업데이트하고 이전 작업을 해당 버전에서 다시 검증하도록 요청했다. ZIP의 원래 기준(Node22.12+)은 보존하고, 실행 환경을 **Node24.22.3 + npm11.19.1**로 맞췄다. 현재 [Node 공식 다운로드](https://nodejs.org/en/download/)에 있는24 LTS 배포본을 NVM으로 설치했다. 이전22.23.2 설치는 유지했다.

## 변경 내용

- 루트와 `frontend/.nvmrc`를 모두 `24.22.3`으로 고정.
- `package.json`: `engines.node`를 `>=24.22.3 <25`, `packageManager`를 `npm@11.19.1`로 명시.
- 기존 lockfile의 모든 의존성 버전은 유지. lockfile root의 Node engine 메타데이터만 갱신.
- npm11 설치 스크립트 정책에 맞춰 기존 `esbuild@0.28.2` 설치 스크립트만 버전 고정 허용. 다른 패키지를 일괄 허용하지 않았다. 확인 명령 `npm install-scripts ls` 결과 미검토 패키지0개.
- Node 테스트 로더를 `--loader`에서 `--import` + `node:module.register()`로 변경. 기존 TypeScript 변환 로더와 테스트 의미는 유지하며 실험적 로더 경고를 제거했다.
- 이전 결과 문서는 최초22 환경의 기록으로 보존. 이번 재실행의 브라우저 캡처·계약 traffic을 갱신했다.
- backend·infra·공통 계약·원본 fixture는 수정하지 않았다. 루트 README의 기존 미커밋 변경도 제외한다.

## 환경 설치 및 활성화

```powershell
nvm install 24.22.3
nvm use 24.22.3
nvm reshim
node --version
npm --version
```

설치 과정에서 NVM의 다운로드 검증이 수행됐으며 정상 설치됐다. 기본 버전을 전환하고 shim 신뢰 정보를 갱신했다. 제한 밖의 실행 환경에서 일반 `node`/`npm` 명령이 각각 `v24.22.3`/`11.19.1`을 반환한다. 별도 Node 경로를 PATH에 덧붙이지 않고 아래 검증을 수행했다.

Codex의 제한된 sandbox 안에서는 NVM이 신뢰 정보를 확인하지 못해 `NVM4306`을 반환할 수 있다. 같은 기본 npm 명령은 허용된 확장 권한에서 정상 작동했다. 이 제한은 Node 버전 호환성 오류와 구분한다.

## 재검증 결과

| 명령 / 시나리오 | Node24 결과 |
|---|---|
| `npm ci` | PASS,148개 설치. esbuild 설정 반영 후 재설치도 PASS |
| `npm run typecheck` | PASS |
| `npm run build` | PASS, 최종3.85초 |
| `npm test` | **9/9 PASS**, `--import` 로더 사용 |
| `npm run test:e2e` | **7/7 PASS**,21.2초, Edge와 실제 WebGL/raycast |
| `node --test tests/api.test.mjs` | 기존 저장 client **6/6 PASS** |
| `node tests/integration.mjs` | 실제 Vite proxy→FastAPI→임시 SQLite, 저장·재조회·충돌 PASS |
| `npm run lint` | exit0, 기존 경고 유지 |
| `scripts/check-browser-contracts.py` (Anaconda Python) | **136개 REST 교환 / 3개 캡처**의 요청·응답 계약 PASS |
| 원본 `tools/check_contracts.py` (Anaconda Python) | **47개 operation / 25개 타입 / fixture PASS** |
| 기존 backend unittest (프로젝트 Python venv) | **4/4 PASS**. Node와 독립적인 기존 workspace 검증 |
| ZIP 파일 바이트 비교 | 전체 추출 원본 불변 PASS |
| 이전/현재 lockfile 의존성 버전 비교 | 변경0건 PASS |

브라우저 검증: 가입/로그인/초대/전시 생성, A/B 독립성, 시안 선택 유지,2D↔3D 공통 배치, 실제 벽/바닥 클릭 신규 배치, 이미지 업로드, 두 context 잠금 경쟁, 단절 초안 폐기/재접속, 공개 편집 잠금, 잘못된 숫자 입력 처리.

## 남은 사항

- `npm audit`의 기존 high4건과 큰 JS chunk 경고는 그대로다. Node 전환을 이유로 Vite 등 패키지의 major 버전을 변경하지 않았다.
- 기존 FastAPI workspace 통합 성공은 v3 실서버 구현 완료를 뜻하지 않는다. v3 인증/scene/WS/S3/외부2기기 통합과 전체 pytest gate는 이전 보고서와 같이 미완료다. Node 업그레이드로404 API가 생성되지는 않는다.
- AWS 리소스·비용 변경 없음. 원격 push/merge 없음.

팀원은 동일 Node/npm 버전에서 `cd frontend` 후 `npm ci`를 실행하면 된다. 앱·좌표·REST·WS 동작 코드를 바꿀 필요 없이 Node24에서 같은 검증을 통과했다.
