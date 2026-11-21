# Day 8 실제 3D 배치 서버 검증

작성일: 2026-11-21 (Asia/Seoul)

**결과: 미수정 FastAPI + 파일 SQLite에서 벽면 이미지·바닥 GLB 작품의 Placement 생성·수정·재조회, 실제 단일 사용자 잠금, 버전 충돌, A/B 독립성 및 서버 재시작 후 영속성을 확인했다. 제품 코드 결함은 발견하지 않았다. 실제 3D UI 조작, 파일 업로드·S3·GLB 렌더링, 두 사용자 협업의 완료를 의미하지 않는다.**

## Git 기준과 통합

- 시작 통합 브랜치: `feature/b-day8-integration` @ `83a3e8db47bcb5c8823ce56a5dc8c6c342266e69`.
- 확인한 A 브랜치: `origin/fix/a-day8-2d-server` @ `2669646ff6919c5dfe19e98dc2d37e39bd381069`.
- A 브랜치는 `83a3e8d`를 조상으로 포함한다. A의 `21e2215` merge로 B 최신 기준을 가져온 뒤 `6528324`, `2669646`으로 검증을 갱신했다. 따라서 A/B의 서버 기준은 동일하다.
- 차이는 13개 파일: 2D E2E·전용 실행/타입 설정·메타데이터 준비 도구·문서·증거. `frontend/src/**`, 생성 타입, `backend/**`, `contracts/**`, `fixtures/**`, `infra/**`는 B 기준과 같다.
- 통합 worktree `/private/tmp/maru-day8-integration`에서 A 브랜치를 일반 merge: `97e9892340471c6824adebb512aa94a76d40def1`. 충돌 없음. 하위 브랜치 중복 merge나 cherry-pick 없음.
- 이 merge에서 별도 B 브랜치 `feature/b-3d-server-verification`, worktree `/private/tmp/maru-3d-server-verification`을 생성했다.
- 검증 도구 커밋: `3946fa6cf19b4e7080a908d4df27669c38d83a71` (`test: verify live 3D placement persistence and lock enforcement`). 아래 최종 증거의 `sourceCommit`과 일치한다. 후속 커밋은 이 결과 문서와 증거만 추가한다.
- `feature/a-day10-integration`은 이번 범위에 포함하지 않았다. 기존 브랜치를 삭제·재작성하지 않았으며 `develop/main`에 병합하지 않는다.

## 실제 실행 환경과 데이터 경계

- 기존 backend Python 3.12 환경을 재사용했다. FastAPI `app.main:app`을 Uvicorn 별도 프로세스, localhost 임의 포트, **workers=1**로 실행했다.
- Alembic `upgrade head`로 매번 새 임시 파일 SQLite를 만들었다. 운영 DB URL이나 `.env`를 받지 않는다. 서버 프로세스·HTTP·WS 응답, 인증 dependency, 잠금·Placement DB 처리를 대역으로 바꾸지 않았다.
- 실제 가입 → 세션 쿠키 → CSRF 발급 → 전시 생성 → 작품 등록 REST를 사용했다. 원문 쿠키·CSRF·lockToken·비밀번호는 증거에서 제외/마스킹했다. 테스트용 DB 자체는 커밋하지 않는다.
- S3 설정은 비웠다. 테스트가 직접 넣은 것은 PNG/GLB **ready Asset 메타데이터 2건**뿐이다. 파일 바이트를 업로드하거나 MIME/signature/GLB self-contained 검사를 새로 통과한 것이 아니다. 그 뒤 Artwork·Placement 생성은 실제 API로 수행했다.
- WebSocket은 한 사용자만 접속해 잠금 획득·해제와 자신의 commit 확인에 사용했다. 실제 두 사용자 경쟁·상호 preview·broadcast·재연결 UI 검증은 다음 단계다. 기존 pytest의 협업 단위 회귀와 구별한다.
- 이 실행은 React 3D UI를 열거나 raycast/TransformControls를 조작하지 않았다. A가 담당할 실제 3D UI E2E를 중복하지 않았다.

## 계약 항목별 증거

| 항목 | 실제 검사와 결과 |
|---|---|
| 작품과 Scene | ready 메타데이터를 참조하는 painting/sculpture 각각 REST 201. Scene GET 200 및 domain schema 통과 |
| 잠금 선행 | `system.hello` protocolVersion `v3.0` → subscribe → 실제 `lock.granted` 토큰으로 `X-Edit-Lock` 전송. grant 8건, 성공 commit 6건, 명시적 release 8건 확인 |
| 신규 배치 | wall/floor 모두 `expectedVersion=0` → version 1. 요청의 모든 배치 필드와 응답 값 정확히 대조 |
| 벽면 수정 | offset, centerY, side, 크기, 두께, 평면 내 회전 수정. `expectedVersion=1` → version 2. A 최종 offset 4.25m / centerY 1.8m / 회전 10도, B offset 2m / centerY 1.6m / side -1 / 회전 -5도 |
| 바닥 수정 | x/z, width/height/depth, y축 회전 수정. A 최종 (6,5)m / 크기 (1.2,1.8,1)m / 회전 35도, B (3,5)m / 회전 -30도. 서버의 x/z·height 저장 검증이며 GLB minY 시각 정규화 검증은 아님 |
| 버전·이벤트 | REST 반환 placement와 `placement.committed`가 동일하고 layoutVersion도 일치. Scene과 GET placements의 값·layoutVersion 재대조 |
| 거부 시 불변 | wall/floor 각각 무잠금 423, 잘못된 토큰 423, stale expectedVersion 409 + latestVersion 2, 범위 밖 좌표 422, 잘못된 CSRF 403. Scene의 issuedAt 이외 전체 상태 불변 |
| A/B 독립성 | A를 B로 복제한 뒤 A의 두 배치를 수정해도 B Scene 불변. B의 두 배치를 수정해도 A Scene 불변. 최종 각 시안 배치 2개, 각 placement version 2 |
| 재시작·재로그인 | Uvicorn 종료 → 같은 파일 DB로 새 프로세스 → 클라이언트 쿠키 폐기 → 실제 로그인 → 두 Scene 재조회. issuedAt 이외 전체 상태 정확히 일치 |
| 원시 SQLite | 최종 네 Placement의 모든 응답 필드를 원시 DB 열과 대조. wall의 x/z와 floor의 wall 전용 열은 NULL. lock 잔여 0, integrity_check=ok, foreign_key_check 위반 0 |

원시 증거:

- [실행 요약·최종 Scene](test-results/day8-3d-server/summary.json)
- [실제 HTTP 요청·응답 48건](test-results/day8-3d-server/http-exchanges.json): 201×5, 200×33, 423×4, 409×2, 422×2, 403×2. **모든 요청 body와 응답 상태·body를 변경하지 않은 계약에 대조했다.**
- [단일 사용자 WS 수신 38건](test-results/day8-3d-server/ws-events.json): hello 8, presence 8, grant 8, commit 6, release 알림 8. 봉투 필수 키·전시 ID·기대 이벤트 내용 검사이며 WS 전체 계약의 완전 자동 검증을 주장하지 않는다.
- [빈 DB migration](test-results/day8-3d-server/migration.txt), [실제 서버 로그](test-results/day8-3d-server/fastapi.txt)

## 회귀 검사

| 검사 | 이번 실행 결과 |
|---|---|
| 새 실제 서버 검증 도구 | PASS: 계약 검증 HTTP 48건 / 단일 사용자 WS 수신 38건 / 원시 DB 대조 / cold restart |
| `PYTHONPATH=backend …/backend/.venv/bin/pytest -q` | **134 passed, 2 xfailed, 5 warnings, 6.26s** |
| `python tools/check_contracts.py` | PASS: API 47 operation / domain 25종 / fixture JSON·PNG·GLB 구조 |
| 병합된 A 2D 증거 재검사 | 저장된 증거 2개에서 HTTP 21건의 요청·응답 계약 및 lock-before-write 증거 PASS. 실제 2D UI E2E는 재실행하지 않음 |
| Node / npm | 기존 격리 Node 24.22.3 / npm 11.19.1 재사용 |
| `npm ci` | PASS: 148 packages. 기존 fsevents install-script 미승인 경고 유지 |
| `npm run typecheck` | PASS: A가 추가한 2D 테스트 타입 설정 포함 |
| `npm run build` | PASS: 2.24s. 기존 500kB 초과 chunk 경고 유지 |
| `npm test` | **14 passed**, skip 0 |

백엔드 pytest 최초 호출은 루트에서 PYTHONPATH 없이 실행해 `app` import 수집 오류가 있었다. 실행 환경을 `PYTHONPATH=backend`로 바로잡아 전체를 다시 실행했고 코드 수정이나 skip으로 회피하지 않았다. 실제 localhost 서버의 최초 실행은 sandbox의 bind 제한으로 시작하지 못해, 허용된 로컬 서버 실행 권한으로 재실행했다. 최종 커밋 도구의 실행은 위 증거에 PASS로 남아 있다.

기존 xfail 2건은 finish/revoke invalid body의 422 선언 공백이다. 해결하거나 숨기지 않았다. 이번 3D 배치 API 검사에서는 새 계약 불일치나 백엔드 결함이 발견되지 않아 `fix/b-*` 앱 수정 브랜치는 만들지 않았다.

## A에게 전달할 준비 상태와 다음 작업

**Scene·Placement·단일 사용자 잠금 API는 A의 실제 3D 배치 조작 검증을 진행할 준비가 됐다.** 공통 Placement와 동일 REST PUT을 사용하며 별도 3D 저장 모델이나 경로를 추가할 필요가 없다.

1. 최신 `feature/b-day8-integration`의 SHA를 3D E2E 보고서에 기록한다. A의 2D 결과 `2669646`은 이미 포함된 이력이므로 하위 브랜치를 다시 병합할 필요가 없다.
2. 3D 브라우저 검증은 A가 수행한다: 실제 벽 raycast와 바닥 클릭 → 잠금 grant → inspector/controls 이동·회전·높이·크기 → PUT → Scene → 새로고침, A/B 독립성. fixture 기반 3D 10개 통과 이력과 실제 서버 3D E2E를 구분한다.
3. 실행 설정은 기존과 같다. backend Python 환경으로 Uvicorn workers=1, `MARU_COOKIE_SECURE=false`, localhost 호스트명을 통일하고, Vite에 `MARU_API_PROXY_TARGET=http://127.0.0.1:4181`을 지정해 `/api`와 `/ws`를 같은 origin으로 프록시한다. 활성 v3 연결에는 레거시 `VITE_API_BASE_URL`을 쓰지 않는다. 4180/4181은 기존 auth/2D 서버와 동시에 점유하지 않는다.
4. A가 추가한 `frontend/tests/v3/serve-2d-backend.py`의 임시 migration DB·메타데이터 준비 방식을 자체 3D 검증에서 재사용할 수 있다. 이는 파일명과 관계없이 동일한 미수정 B 앱을 실행한다. 별도 3D UI 테스트 작성·수정은 A 소유다.
5. **파일 로딩 제한:** `MARU_S3_BUCKET`이 비어 있으면 `/api/assets/{id}/read-url`은 `503 S3_NOT_CONFIGURED`다. 현재 3D 소스는 파일 URL이 없을 때 대체 박스와 실패 안내를 표시하도록 구현돼 있다. 이는 소스 확인이며 이번에 UI로 재현한 것은 아니다. 메타데이터만으로 실제 이미지 텍스처·GLB 렌더링 성공을 보고하면 안 된다. 별도 파일 로딩 검증에는 허용된 저장소 환경과 실제 파일 바이트가 필요하며, 이번에는 AWS 작업이나 프론트 변경으로 우회하지 않았다.
6. 실제 두 사용자 WebSocket 협업과 충돌·재연결 P0 게이트는 다음 단계로 남긴다. 따라서 Day 8 전체 완료로 선언하지 않는다.

지금 사용자가 콘솔에서 수행할 AWS 작업은 없다. A에게 통합 SHA와 위 범위를 전달하면 된다. 검증에 사용한 두 Uvicorn 프로세스는 모두 종료됐고 사용자 서버를 남겨 두지 않았다.

## 보존 및 변경 범위

원본 `feature/b-ops-cloudwatch` worktree의 HEAD·브랜치·status·diff 및 미커밋/미추적 파일 17개 내용 해시를 기존 보존 기록과 대조해 모두 일치함을 확인했다. 이 worktree를 stash/reset/정리하지 않았다. 변경은 새 B 검증 도구와 이 문서·증거이며 A 제품 코드·계약·fixture·AWS·DB 앱 모델은 수정하지 않았다.

최종 문서 커밋과 통합 merge의 SHA는 Git 이력 및 작업 완료 응답에서 확인할 수 있다. `summary.json.sourceCommit`은 실제 실행한 검증 도구의 커밋으로 고정한다.
