# Day 8 · A 프론트엔드 2D 실서버 연동 결과

작성일: 2026-11-21 (Asia/Seoul)

**결과: 최신 B 통합본에서 React 2D 작품 선택·캔버스 배치·저장·재조회·새로고침·A/B 독립성과 단일 사용자 잠금 획득 후 저장을 검증했다. 제품 코드 오류는 발견하지 않아 테스트·설정·문서만 추가했다. 3D와 다중 사용자 WebSocket 협업 E2E는 실행하지 않았고 여기서 작업을 종료한다.**

## 1. Git·계약 기준

| 항목 | 확인 결과 |
|---|---|
| A+B 최종 검증 기준 | `origin/feature/b-day8-integration` @ `83a3e8db47bcb5c8823ce56a5dc8c6c342266e69` |
| 이번 기능 브랜치 | `fix/a-day8-2d-server`. 최초 `a4a7e10`에서 분기한 뒤 작업 중 갱신된 B 기준을 `21e221511c1aefeab2f786f651ccddcc191522de`로 일반 merge하고 모든 필수 게이트 재실행 |
| 검증 코드 커밋 | 최초 `4124d88a47113e455665507dd8a84d6799f8db82`, 최신 B 기준의 참조 벽 거절 검사 `6528324af6111f566a12fd43055ae3ab600825dd` |
| A의 최신 3D E2E 수정 | `origin/fix/a-3d-placement-readiness` @ `b241cc6f9bbfd6b1ce0703572df014da3ab5e67d`. 최종 B 기준에는 이미 포함됐음을 확인. 이번에는 그 3D 검사를 실행하지 않음 |
| 계약 패키지 | 저장소의 `.team-reference/MARU_v3_team_contract/` 추출본을 사용. 이 폴더에는 원본 ZIP 파일 자체가 없어 ZIP 전체 바이트 비교는 재수행하지 않음 |
| 계약 대조 | AGENTS·마스터 계획·REST/domain/WS 3종 모두 추출본과 줄바꿈 정규화 후 텍스트 일치. checkout의 CRLF와 참조본 LF 차이만 있음 |
| 불변 확인 | B 기준 대비 `backend/**`, `infra/**`, `contracts/**`, `fixtures/**`, 생성 타입 및 `frontend/src/**` 변경 없음 |

원래 작업 폴더의 `feature/a-day10-integration`과 미커밋 README 수정·NODE24_MIGRATION.md 삭제는 그대로 보존했다. 이번 브랜치는 별도 `.worktrees/a-day8-2d`에서 작업했고, Day 10 변경을 병합하지 않았다. `develop`, `main`, B 통합 브랜치로 직접 푸시·병합하지 않았다.

최초 검증과 문서 커밋을 푸시한 직후 원격 확인에서 B 기준이 갱신된 것을 발견했다. 최신 B의 배치 API 테스트·실전시 검증 도구·A의 기존 3D 테스트 수정은 B 원격 내용 그대로 일반 merge했다. `.gitignore` 한 곳의 충돌은 두 ignore 규칙을 모두 유지하여 해결했고 백엔드·계약을 수동 수정하지 않았다. 아래 수치와 첨부 증거는 **최종 `83a3e8d` 기준 재실행** 결과다. 이전 커밋의 `a4a7e10` 검증 기록은 이력으로 남아 있다.

## 2. 실제 서버 연결과 데이터 준비

- 제품의 REST는 상대 경로 `/api`, 편집 잠금은 같은 origin의 `/ws/exhibitions/{id}`를 사용한다. 실제 개발 설정은 `MARU_API_PROXY_TARGET`이며 기본값은 `http://127.0.0.1:8000`이다. 비활성 레거시용 `VITE_API_BASE_URL`을 v3 설정으로 사용하지 않았다.
- 이번 검사는 Vite `http://127.0.0.1:4180` → FastAPI `http://127.0.0.1:4181`로 실제 `/api`와 WS Upgrade를 프록시했다. `reuseExistingServer: false`로 다른 서버를 잘못 재사용하지 않는다.
- B의 **수정하지 않은** `app.main:app`을 Uvicorn 1 worker로 실행했다. Alembic으로 매 실행 새 임시 SQLite DB를 만들었고, 실제 가입·로그인·세션·CSRF·권한·잠금·버전·Placement 검증을 사용했다.
- 작품 파일 업로드·S3는 이번 범위가 아니다. 테스트 전용 런처가 임시 DB에 PNG/GLB의 **ready Asset 메타데이터만** 넣었고, Artwork 등록은 실제 인증된 REST POST로 수행했다. 파일 바이트·서명·complete 검증을 통과했다고 주장하지 않는다. 메타데이터 준비 CLI는 임시 디렉터리·전용 DB 이름과 manifest를 검사하여 운영 DB를 받지 않는다.
- `page.route`, `routeWebSocket`, MSW, 서버 인증 dependency override, 파일 저장소 대역을 사용하지 않았다. 테스트에 합성 초기 데이터를 넣는 것과 HTTP/WS 응답을 mock하는 것을 구분한다. 모든 선택·잠금·저장·재조회 응답은 실제 B 앱과 DB에서 생성됐다.

## 3. React 2D 검증 절차·결과

| 검사 | 실제 절차와 결과 |
|---|---|
| 벽면 선택·배치 | 카탈로그 선택 → 실제 `lock.granted` → 활성화된 inspector 확인 → Konva 북쪽 벽 클릭 → offset `3.25m`, centerY `1.8m`, 폭 `1.1m`, 회전 `10°`로 저장 200 |
| 최초 생성 | UI의 첫 PUT `expectedVersion=0`, 서버 `placement.version=1`. 저장한 모든 Placement 필드와 응답 필드를 비교 |
| 재조회·새로고침 | 실제 GET scene 및 GET placements 응답 확인. 새로고침 후 inspector의 문자열 값이 서버 좌표와 정확히 일치 |
| A/B 독립성 | UI에서 A를 B로 복제 → B의 동일 작품을 `4.25m`로 이동·저장 → B version 2, A는 original placement 전체 객체 그대로 유지. B 새로고침과 A로 복귀 후 각각의 값 확인 |
| 바닥 클릭·드래그 | 실제 Konva 클릭으로 `(2.99, 2.99)m` 신규 저장 → 새로고침 → 실제 mouse drag로 `(3.99, 3.99)m` 이동·version 2 저장 → 새로고침 후 x/z 정확히 유지 |
| 잠금 선행 | UI PUT 4건 모두 실제 grant 수신 순서가 PUT보다 먼저이고, 받은 lockToken과 요청 헤더 일치·CSRF 존재 확인. 최초 expectedVersion 0, 기존 배치 수정 1 |
| 서버의 무잠금 거절 | 유효 세션·CSRF가 있어도 X-Edit-Lock 없는 실제 PUT은 **423 `LOCK_EXPIRED`**, 전후 GET scene의 placements는 빈 배열 그대로 |
| 참조 벽 보호 | A/B 모두 같은 외곽 벽을 참조한 상태에서 2D 벽 편집 모달로 높이 변경 → 실제 PUT geometry **409 `WALL_HAS_PLACEMENTS`**, affectedLayouts에 A/B 모두 포함. 거절 후 로컬 높이 입력 `3.5` 보존, GET scene의 geometry와 A placement 전체 불변 |
| 프론트 오류 | 두 시나리오의 브라우저 `pageerror` 0건. 제품 코드 수정 필요 없음 |

캔버스 클릭 목표는 벽 `3.25/4.25m`, 바닥 약 `3/4m`이며, 픽셀 입력과 기존 1cm 스냅으로 바닥 값이 `2.99/3.99m`가 됐다. **클릭 목표 근접 검사와 저장 후 정확한 동일성 검사는 별개**다. 후자는 허용 오차 없이 요청 Placement·실제 DB 조회 응답·새로고침 입력값이 일치하는지 검사했다.

확인한 요청·응답 형태:

```text
POST /api/exhibitions/{id}/artworks                      201
GET  /api/layouts/{id}/scene                            200
GET  /api/layouts/{id}/placements                       200
PUT  /api/layouts/{id}/placements/{artworkId}            200
PUT  /api/layouts/{id}/placements/{artworkId} (no lock)  423 LOCK_EXPIRED
PUT  /api/exhibitions/{id}/geometry (referenced wall)    409 WALL_HAS_PLACEMENTS

request:  {expectedVersion: 0|1, placement: wall|floor}
response: {placement: {..., version: 1|2}, layoutVersion: ...}
```

문제 재현용 원문 토큰·쿠키·서명 URL은 기록하지 않는다. 저장 증거에는 `lockMatched`, `csrfPresent`, `grantBeforeRequest` boolean만 보존했다.

## 4. 실행 결과와 증거

환경: Windows, Node24.22.3/npm11.19.1, Python3.12.10, 설치된 Edge headless. 루트의 기존 `.venv`를 `PYTHON`으로 지정했으며 이번 작업에서 의존성 버전이나 Python 환경을 변경하지 않았다.

| 명령 | 실제 결과 |
|---|---|
| `npm ci` | PASS, lockfile 기준 148개 설치 |
| `npm run typecheck` | PASS, 2D 테스트·추가 설정 포함 |
| `npm run build` | PASS, 6.21초. 기존 500kB 초과 chunk 경고 유지 |
| `npm test` | **14 passed**. 기존 좌표·API·잠금 단위 회귀이며 전체 협업 E2E를 의미하지 않음 |
| `npm run test:e2e:2d:server` | **2 passed, 최종 29.1초**, 실제 React·FastAPI·SQLite·단일 사용자 WS 잠금 |
| `python scripts/check-2d-server-evidence.py` | **21개 실제 HTTP 요청/응답·2개 시나리오**, 원본 REST/domain schema와 잠금 선행 증거 PASS |
| backend `pytest -q -p no:cacheprovider` | **134 passed, 2 xfailed, 5 warnings, 26.85초**. B의 최신 테스트 포함, 서버 소스 불변. 기존 finish/revoke 422 선언 공백과 deprecation 경고 유지 |
| `python tools/check_contracts.py` | **47 operation / 25 domain types / fixtures PASS** |

검토용 증거:

- [A/B 벽면 배치 화면](test-results/day8-2d/wall-actual-server.png), [바닥 드래그 후 재조회 화면](test-results/day8-2d/floor-actual-server.png)
- [벽면 요청·응답 및 잠금 순서](test-results/day8-2d/wall-evidence.json), [바닥 요청·응답 및 잠금 순서](test-results/day8-2d/floor-evidence.json)

새 실행의 HTML·실패 trace·원본 실행 로그는 ignore된 `day8-2d-report/`, `day8-2d-artifacts/`, `day8-2d-run.log`에 생성된다. trace에 임시 세션 정보가 포함될 수 있어 커밋하지 않는다.

## 5. 수정·추가 파일

제품 소스는 변경하지 않았다.

- `frontend/package.json`: `test:e2e:2d:server` 명령.
- `frontend/playwright.2d-server.config.ts`: 2D 전용 실제 서버/포트/실행 설정.
- `frontend/tests/v3/serve-2d-backend.py`: 미수정 B 앱·임시 migration DB 실행 및 파일 메타데이터 준비.
- `frontend/tests/v3/2d-server-browser/placement.spec.ts`: 벽면·바닥·새로고침·A/B·잠금 회귀 시나리오.
- `frontend/scripts/check-2d-server-evidence.py`: 실제 캡처의 원본 계약 검사.
- `frontend/tsconfig.json`: 새 테스트와 설정의 타입 검사 포함.
- `frontend/.gitignore`: 임시 검사 산출물 제외.
- `frontend/README.md`, 본 보고서와 `frontend/docs/test-results/day8-2d/`: 재실행·검토 증거.

## 6. 재실행

프론트 폴더에서 Node24를 사용한다. B 의존성이 설치된 Python을 지정한다. 일반 checkout의 루트 `.venv`를 쓸 때는 다음과 같다. 연결된 worktree에서는 원래 저장소 `.venv`의 절대 경로를 지정한다.

```powershell
cd frontend
$env:PYTHON=(Resolve-Path ../.venv/Scripts/python.exe).Path
npm ci
npm run typecheck
npm run build
npm test
npm run test:e2e:2d:server
& $env:PYTHON -B scripts/check-2d-server-evidence.py
```

4180/4181 포트를 쓰는 기존 auth 검사와 동시에 실행하지 않는다. 기본 브라우저는 설치된 Edge이며 `MARU_BROWSER_CHANNEL=chrome`으로 설치된 Chrome을 선택할 수 있다. 테스트 서버는 사용자·운영 DB와 AWS 자격증명을 쓰지 않는다.

## 7. B에게 전달할 사항과 종료 범위

**이번 2D 범위에서 재현된 백엔드 결함이나 계약 수정 요청은 없다.** 위 요청·응답 증거와 기능 브랜치를 통합 검토하면 된다. 무잠금 423과 참조 벽 409 거절은 정상 동작이다. B 최신 보고서에서 요청한 실행 SHA·asset 준비 방식·PUT/Scene 좌표와 버전·A/B 독립성·참조 벽 409 증거를 모두 남겼다. 기존 두 xfail 계약 공백은 변경하지 않았다.

3D, 다중 사용자 잠금 경쟁·broadcast·재연결 전체, 실제 S3 업로드/만료, AWS·외부 두 기기 검증은 이번 결과에 포함하지 않는다. 최종 B 기준에 A 3D 테스트 커밋이 포함됐다는 상태만 확인하고 추가 검증하지 않는다.
