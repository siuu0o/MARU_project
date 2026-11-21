# Day 8 최종 Git 통합·Mac 기본 검증과 A 교차 협업 준비

작성일: 2026-11-21 (Asia/Seoul)

## Git 통합 기준

- fetch 후 B 원격·로컬 통합 HEAD는 모두 `4cd66ca6587d5dd466008c9c3c64915c59ff5005`였고 통합 worktree는 clean이었다.
- A 협업 브랜치: `fix/a-day8-ws-collaboration` @ `c6ee300a31d719d297d0b97642778419586ea81f`.
- A 초대 수정 브랜치: `fix/a-day8-invite-route` @ `041a79dd61aea941b3e8852777cdeaddf8a2dced`.
- `041a79d`는 `c6ee300`의 조상이다. A의 `afd6657`에서 초대 수정이 협업 브랜치에 병합됐고, `38ad36b`에서 B의 `4cd66ca`까지 포함했다. **협업 브랜치 하나만 일반 merge**했다. 중복 merge·cherry-pick 없음.
- merge 및 **실제 검증 checkout SHA**: **`e3a12cb00684a6ec42ba62dd31b0c778ebe00a9e`**. 충돌 없이 통합했다. 후속 B 커밋은 이 문서와 검사 기록만 추가한다.
- 검증된 frontend/src tree: `e8a79cacb52aca81dd9dc2061986eb26c7a1988b`, backend/app tree: `25341549446aed777de001080f543f93b6f20bd5`. A `c6ee300`의 제품 tree와 각각 동일하다.
- B WS 검증 `3ec19dd`·증거 `4a152be`는 시작 통합본에 이미 포함돼 있었다. `feature/b-3d-server-verification`의 `6920c48`도 포함 상태라 다시 병합하지 않았다.
- Day 10 브랜치 `2aba0868a886709c7c6f95e257dbe667f22490fe`는 통합 HEAD의 조상이 아니다. 제품 diff는 아래의 초대 수정 2개 파일뿐이며 Day 10 변경을 가져오지 않았다.
- 결과 기록용 B 브랜치: `feature/b-day8-final-verification`, worktree `/private/tmp/maru-day8-final-verification`. 최종적으로 `feature/b-day8-integration`에 일반 merge한다. 최종 문서 포함 통합 HEAD는 종료 응답과 원격 Git 이력에서 확인한다. 실제 테스트 실행 SHA와 문서 포함 HEAD를 구분한다.

## 초대 URL 수정 반영

`frontend/src/App.tsx`가 실제 서버의 `/invitations/accept?token=…`을 라우팅하며 `/invite/:token` 별칭도 유지한다. `frontend/src/pages/HomePage.tsx`의 InvitePage가 query/path token을 읽고, 토큰 누락 시 안내와 수락 차단을 표시한다. URL 변경 시 route key로 초대 상태를 초기화한다.

이는 사용자가 요청한 A의 제품 수정이며 B가 임의 수정한 것이 아니다. 추가 제품 수정이나 계약 변경은 없다. 새 협업 테스트·설정·문서·증거와 auth 회귀가 함께 들어왔으며, 예상 밖 제품 변경이나 계약 충돌은 발견되지 않았다.

## 검증 환경과 증거 보존

기존 격리 Node24.22.3/npm11.19.1 및 backend Python 3.12 환경을 재사용했다. Mac 설치 Chrome headless를 `MARU_BROWSER_CHANNEL=chrome`으로 선택했다. 통합 worktree에서 설치·typecheck·build·단위 테스트를 실행했다. 브라우저 검사는 동일 SHA의 **별도 detached worktree** `/private/tmp/maru-day8-final-browser`에서 실행해 A가 커밋한 캡처·트래픽 기록을 원본 통합 worktree에서 덮어쓰지 않았다.

원본 ZIP에서 계약·fixture를 브라우저 worktree의 `.team-reference/MARU_v3_team_contract/`에 준비했다. 저장소 `contracts/**`, 존재하는 패키지 fixture 파일을 원본 ZIP과 **바이트 단위 대조**해 일치함을 확인했다. 이것은 A의 evidence checker가 요구하는 참조 경로 준비이며 공통 파일 수정이 아니다.

브라우저 체크아웃은 `e3a12cb`이다. A 3D/WS 검사 설정의 `backendReference`는 실행 당시 원격 ref `4cd66ca`를 기록할 수 있다. 실제 checkout `source.head`와 제품 tree를 함께 확인해야 한다. 서버 제품은 그 기준과 같고 frontend는 초대 수정이 포함된 A 최신 tree다.

결과 로그·상태코드 수집은 `docs/test-results/day8-final-integration/`에 보관한다. 원문 쿠키·잠금/초대 토큰·서명 URL이 들어갈 수 있는 브라우저 원시 JSON/trace·DB는 커밋하지 않는다.

## 최종 기본 검사 결과

| 검사 | 결과 |
|---|---|
| `npm ci` | PASS, 148 packages / Node24.22.3·npm11.19.1 |
| `npm run typecheck` | PASS, 2D·3D·WS 검사 설정 포함 |
| `npm run build` | PASS, 4.19s(명령 전체). 기존 500kB 초과 chunk 경고 유지 |
| `npm test` | **14 passed**, skip 0 |
| Chrome `npm run test:e2e` | **10 passed**, fixture 기반. 실제 서버 검사와 구별 |
| Chrome `npm run test:e2e:auth` | **3 passed**, 가입·로그인·실제 서버 초대 URL 수락·재사용 거부·토큰 누락 차단 |
| Chrome `npm run test:e2e:2d:server` | **2 passed**, 실제 FastAPI/SQLite / 계약 검증 HTTP **21건** |
| Chrome `npm run test:e2e:3d:server` | **4 passed**, 실제 FastAPI/SQLite·로컬 파일 저장소 대역 / 계약 검증 HTTP **26건**, PNG/GLB 바이트 일치 |
| Chrome `npm run test:e2e:ws:server` | **3 passed**, 실제 React **2D↔2D** 두 계정 / HTTP **16건**, native WS **120프레임**, 토큰 대조 쓰기 **10건**, 원시 DB 행 대조 **12건** |
| backend 전체 `PYTHONPATH=backend …/backend/.venv/bin/pytest -q` | **134 passed, 2 xfailed, 5 warnings, 8.07s** |
| backend runtime 계약 응답 수집 | **47개 operation 모두 성공 상태 실행 확인**. 전체 계약 조합의 완전 검증을 뜻하지 않음 |
| `python tools/check_contracts.py` 및 ZIP 대조 | PASS: 47 API operation / 25 domain types / fixture 및 원본 바이트 일치 |

브라우저 E2E는 **총 22 passed**, 실패·skip·기대값 완화 없음. 테스트 소스나 제품 코드를 B가 수정하지 않았다. 원본 A 초대 경로 수정이 실제 통합 코드에서 동작함을 auth E2E로 재확인했다. 기존 optional fsevents install-script 미승인 안내와 bundle 크기 경고는 유지하며 의존성·빌드 설정을 변경하지 않았다.

새 서버 측 결함은 발견되지 않았다. 기존 xfail 2건은 finish/revoke 요청 검증의 422 응답 선언 공백이다. 관련 5 warnings에는 이 공백과 기존 Starlette TestClient deprecation이 포함된다. 공통 계약 승인을 거쳐 처리할 항목으로 남기며 실패를 숨기기 위해 새 xfail/skip을 추가하지 않았다.

[검사 요약](test-results/day8-final-integration/summary.json), [backend 전체 결과](test-results/day8-final-integration/backend.txt), [operation별 실제 상태코드](test-results/day8-final-integration/backend-operations.json), [Chrome 실행 결과](test-results/day8-final-integration/browser-results.json)를 함께 확인할 수 있다. 같은 폴더에 각 npm/E2E·evidence checker 실행 로그도 보관한다.

## A가 사용할 실제 서버 환경

먼저 최종 통합 SHA를 종료 보고에서 받아 확인하고 새 A 작업 worktree에서 시작한다. 기존 미커밋 checkout을 정리하거나 reset할 필요가 없다.

```sh
git fetch origin
git worktree add -b feature/a-day8-cross-collaboration ../MARU_day8_cross origin/feature/b-day8-integration
cd ../MARU_day8_cross
git rev-parse HEAD
```

출력 HEAD가 B 종료 보고의 최종 SHA와 같은지 확인한다. 브랜치/디렉터리 이름이 이미 존재하면 새 이름을 사용하며 기존 것을 삭제하지 않는다. 새 worktree의 frontend에서 Node24와 설치된 backend Python의 절대 경로를 지정한다. Mac 재현 예시는 다음과 같다. A의 Windows에서는 기존 `.venv/Scripts/python.exe` 경로와 PowerShell 환경변수 표기만 맞춘다.

```sh
cd frontend
export PATH=/private/tmp/maru-stage3-runtime/bin:$PATH
export PYTHON=/Users/ialim/Desktop/3_2/CloudComputing/MARU/MARU_project/backend/.venv/bin/python
export MARU_BROWSER_CHANNEL=chrome
npm ci
npm run typecheck
npm run build
npm test
```

기존 2D↔2D 실제 UI 회귀는 `npm run test:e2e:ws:server`다. 설정이 Vite 4210 → FastAPI 4211을 띄우고, Alembic으로 새 임시 SQLite를 만들며 실제 HTTP/WS를 연결한다. 별도 사용자 서버·운영 DB를 쓰지 않고 완료 후 종료한다. **이 명령은 2D↔3D 검사가 아니다.** 새로운 교차 UI 조합은 A가 별도 테스트로 작성한다.

수동 준비가 필요하면 같은 frontend 디렉터리에서 두 터미널로 다음 기존 런처를 사용할 수 있다. 첫 터미널은 위 PYTHON 환경을 유지한다.

```sh
# 터미널 1: 실제 FastAPI, 새 SQLite migration DB, WS workers=1
export MARU_WS_TEST_STATE=/private/tmp/maru-day8-cross-state.json
"$PYTHON" -X utf8 tests/v3/serve-ws-backend.py

# 터미널 2: Node24의 Vite, HTTP와 WS 모두 동일 origin으로 프록시
MARU_API_PROXY_TARGET=http://127.0.0.1:4211 \
  node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4210 --strictPort
```

런처는 `MARU_COOKIE_SECURE=false`, S3 미설정, 별도 임시 SQLite를 사용한다. 실제 가입·초대·수락으로 두 계정을 준비한다. 테스트용 작품 메타데이터가 필요하면 같은 STATE 경로로 기존 `--seed-asset 전시ID` 모드를 사용한다. 이 CLI는 조각의 ready Asset 메타데이터만 준비하며 Artwork 등록과 배치 저장은 실제 API를 거쳐야 한다. 실제 파일 검증 완료로 보고하면 안 된다.

이미지·GLB 바이트 렌더링도 포함하려면 A의 `serve-3d-backend.py`와 `playwright.3d-server.config.ts`의 4190/4191·loopback 저장소 구성을 재사용한다. 이 방식은 실제 B upload/complete와 파일 바이트를 쓰지만 AWS IAM·서명·만료 검증은 아니다. WS 런처의 S3 미설정 상태에서는 read-url 503과 대체 박스 표시가 예상된다. 새로운 저장소 우회 코드를 제품에 추가하지 않는다.

필수 설정: `MARU_API_PROXY_TARGET` 사용, `/api`와 `/ws` 같은 origin 프록시, 호스트명을 `127.0.0.1`로 통일, 로컬 cookie secure=false, Uvicorn workers=1, 기존 4180/4181(auth·2D)·4190/4191(3D)·4210/4211(WS) 포트 중복 실행 금지. 기존 런처와 별도 개발 서버를 동시에 같은 포트에서 실행하지 않는다. 비활성 레거시 `VITE_API_BASE_URL`을 v3 API 설정으로 사용하지 않는다.

## A에게 남길 교차 협업 검증

- 서로 다른 두 계정·브라우저 context로 같은 private 전시·시안에 참여하고 한쪽 2D, 다른 쪽 3D에서 작업한다. 실제 초대 URL을 그대로 사용한다.
- 두 편집기의 작품별 grant/denied·상대 잠금 표시·조작 차단을 확인한다. 실제 CSRF·X-Edit-Lock·expectedVersion을 사용한다.
- 한쪽 미저장 preview가 상대 편집기에 나타나되 DB에는 저장되지 않는지, 명시적 저장 후 동일 Placement와 version/layoutVersion으로 확정되는지 확인한다. 벽 offset/centerY/side/회전과 바닥 x/z/크기/회전을 구분한다.
- 잠금 해제·인계 후 반대 편집기 저장, 2D/3D 좌표 일치·Scene 재조회·새로고침을 확인한다.
- stale version 409에서 초안 폐기·재조회, 연결 종료 시 토큰 폐기·서버 잠금 반환, React 자동 재접속 후 hello→GET scene/placements→subscribe→새 acquire 순서와 자동 재저장 없음까지 확인한다.
- 검사한 source SHA, 실제 서버/DB 방식, 파일 바이트·저장소 대역 사용 여부와 스크린샷·요청/응답·원시 DB 증거를 남긴다. 브라우저 context 2개와 실제 외부 기기 2대를 구별한다.

이 단계에서 B는 새로운 2D↔3D 교차 협업 E2E를 수행하지 않는다. 외부 두 기기 HTTPS/WSS·실제 네트워크 단절·프록시·GPU/성능·실제 S3는 별도 미완료 범위다. 기존 finish/revoke invalid-body 422 계약 공백 2건도 남아 있다. 공통 계약은 임의 수정하지 않았다.

## 보존과 종료 범위

원본 `feature/b-ops-cloudwatch`의 HEAD·브랜치·status·diff 및 미커밋/미추적 파일 17개 해시를 기존 보존 기록과 대조해 모두 일치함을 확인했다. 시작 통합 worktree는 clean이었고 브라우저 출력은 별도 detached worktree에 보관했다. 기존 A/B 제품 파일·캡처를 정리하거나 stash/reset하지 않았다. `develop/main` refs도 그대로다.

검사 도구가 띄운 임시 서버는 종료됐으며 사용자 서버를 남기지 않았다. 기존 검증 worktree는 결과 확인을 위해 유지한다. 사용자가 직접 수행할 AWS·배포 작업은 없다. A에게 최종 통합 SHA와 이 실행 안내를 전달하고 2D↔3D 실제 React 협업 검증을 별도 진행하면 된다. 이번에는 여기서 멈추며 Day 8 전체 P0 완료로 선언하지 않는다.
