# MARU 팀원 B 개발 결과 및 A 프론트엔드 연동 인수인계

작성일: 2026-11-18  
작성 담당: B — 백엔드·DB·WebSocket 서버·시뮬레이션·AWS 배포 준비  
전달 대상: A — 프론트엔드·2D/3D 편집기·WebSocket 클라이언트

## 1. A에게 전달하는 현재 개발 상태

B는 MARU v3.0 공통 계약을 기준으로 인증, 전시·권한·초대, 공간 구성, 작품·배치,
실시간 편집 서버를 구현했고, 도면 분석·시뮬레이션·게스트 관람·관측 비교·CSV/JSON 출력과
DB·운영 설정도 개발했다. 기존 구현을 검토하면서 누락된 API와 입력 검증, 잠금·시뮬레이션 결함을 보완했다.

**현재 결과는 B의 백엔드 개발·로컬 검증 결과다. 프론트 연결, AWS 배포, 실제 두 기기 협업까지
완료한 전체 서비스 결과는 아니다.** 기능별 상태와 미완료 사항은 아래에 구분했다.

A가 먼저 알아야 할 사항:

1. REST 계약의 **47개 operation이 구현되어 있으며, 각각 정상 HTTP 응답을 실제 실행해 응답 스키마를 검사했다.**
2. 최신 핵심 API·WS 서버를 확인할 브랜치는 **`fix/b-ws-contract` (`e46b624`)**다.
   이 브랜치에는 REST 수정도 포함되어 있다.
3. 시뮬레이션·DB·출력 후속 수정은 별도 브랜치에 있다. **최신 수정 전체가 모인 단일 원격 브랜치는 아직 없다.**
4. 이 문서의 브랜치 `feature/b-handoff-review`는 보고서 제출용이다. 이 브랜치를 최신 백엔드 통합본으로 사용하면 안 된다.
5. `develop`에는 이번 수정들을 병합하지 않았다. 통합 기준과 병합 순서는 두 사람이 확인한 뒤 결정한다.
6. `contracts/**`, `fixtures/**`, A의 프론트 코드는 변경하지 않았다.

## 2. 공통 개발 기준

A와 B가 함께 사용할 기준은 기존 확정 패키지다.

| 기준 파일 | 확인할 내용 |
|---|---|
| `MARU_MASTER_PLAN_v3.md` | 제품 범위, 좌표 수식, 권한·공개 잠금, 기능 우선순위와 수용 기준 |
| `contracts/openapi.yaml` | REST 경로·메서드·JSON 키·요청/응답·상태 코드 |
| `contracts/domain.schema.json` | 공통 DTO, enum, 필수 필드와 범위 |
| `contracts/ws.protocol.md` | 실시간 이벤트, 잠금, preview/commit, 재연결 |
| `AGENTS.md` | A/B 수정 범위와 공유 계약 변경 규칙 |
| `fixtures/scene.json`, `scene_B.json` | A의 2D·3D·API mock 개발용 공통 예시 |

확정 ZIP과 저장소의 기획서·AGENTS·계약 3종·공통 fixture가 동일함을 확인했다.
기존 UI 소스는 디자인·사용자 흐름의 참고 자료이며 localStorage나 데모 수치를 실제 서버 데이터로 사용하지 않는다.

## 3. B가 개발한 기능

표의 ‘구현’은 서버 코드와 해당 로컬 검증 범위를 뜻한다. A의 화면에서 사용할 수 있는지는 프론트 연동으로 확인해야 한다.

| 영역 | B 개발 결과 | 검증 상태·남은 작업 |
|---|---|---|
| 백엔드 기반 | FastAPI, Pydantic, SQLAlchemy, SQLite, Alembic, health API | 로컬 실행·마이그레이션 검증. EC2 기동 미검증 |
| 인증 | 이메일·비밀번호 가입/로그인, 비밀번호 해시, 세션 쿠키, 내 정보·로그아웃, CSRF 토큰 | 정상 인증과 보호 API의 무세션 거부 검사. 로그인 429 정책 미확정 |
| 전시·권한 | 전시 생성/조회/수정, owner/edit/view, 공개 전환·최종 시안 지정 | 서버 권한·공개 잠금 적용. 실제 UI 권한 표시는 A 연동 필요 |
| 초대·멤버 | 초대 발급·수락, 만료·1회 사용 처리, 멤버 권한 변경·삭제 | 성공/만료/재사용 검사. 초대 수락의 SQLite 시각 비교 500 오류 수정 |
| 공간 | 외곽 4벽·출입구 초기 생성, geometry 조회/수정, 문·벽 검증 | 어느 시안에서든 참조 중인 벽 구조 변경을 409로 거부하는 검사 포함 |
| 시안 | 빈 시안 생성, 목록·복제·삭제, 시안별 독립 Placement | HTTP 시안 생명주기·복제 배치 검사. A/B 화면 연동 필요 |
| 파일·작품 | 업로드 ticket, complete, 임시 read URL, 작품 목록·생성·제목 수정·미배치 삭제 | mock S3 기반 호출 검사. 실제 private S3 업로드·CORS·브라우저 재열기 미검증 |
| 공통 배치·scene | wall/floor 배치 입력, 좌표·공간 충돌 검증, 잠금·버전 확인, scene 조회 | 2D/3D가 사용할 공통 REST와 DTO 구현. 실제 2D↔3D 일치는 A와 검증 필요 |
| 실시간 협업 | 사용자 presence, 시안 구독, 작품 잠금 acquire/renew/release, preview·commit 방송 | DB 동시 잠금 경쟁·잠금 정리·재연결 관련 로컬 검사. 외부 두 기기 협업 미검증 |
| 도면 분석 | OpenCV 기반 벽 후보 추출, 실측·이미지 영역 기준 좌표 변환 | 합성 도면 fixture 검사. 인식 결과는 A의 승인·보정 UI를 거쳐 geometry로 저장해야 함 |
| 시뮬레이션 | DB queue·별도 worker, A*·공통 seed 프로필, 반복 A/B 비교, 진행/결과 조회 | seed·시안 순서 불변·점유/대기·벽 장애물 검사. 실제 EC2 성능 미측정 |
| 게스트 관람 | 동의 후 visitToken 발급, 공개 확정 scene, 위치·작품 열람 이벤트, 종료·철회 | 토큰 기반 HTTP 흐름 검사. A의 동의·1인칭 관람 UI 미검증 |
| 관측 비교 | 방문·열람·공간 관측과 시뮬레이션 비교 API | 합성 데이터 검사. 관측/예측 히트맵 시간 단위 정규화 추가 검토 필요 |
| 설치안 출력 | 선택한 시안의 CSV·JSON 출력 | 작품이 있는 A/B 각각의 좌표·문자열과 finalLayout 불변 검사 |
| 운영 준비 | DB WAL, 로그 allow-list, CloudWatch agent 설정, Runbook | 로컬 DB 복구 검증. AWS 리소스 생성·권한·로그 수집·배포는 미진행 |

## 4. 이번 검토에서 보완한 내용

기존 정상 기능과 공통 API를 유지하면서 다음 항목을 수정·검증했다.

- 빠져 있던 작품 제목 `PATCH`와 미배치 작품 `DELETE` API 및 전용 테스트 추가.
- 작품이 다른 시안에라도 배치되어 있으면 원본 작품 삭제를 409로 거부.
- 전시 PATCH의 명시적 `null` 거부, wall/floor 전용 필드 분리와 추가 필드 거부.
- 문 크기, 초대 만료 1–7일, 목적별 MIME와 이미지 8MiB·GLB 15MiB 제한 보완.
- 숫자 문자열이나 boolean이 정수로 자동 변환되어 요청 계약을 통과하던 문제 차단.
- `ApiError.details` 필수 객체와 입력 검증 오류 직렬화 보완.
- 쿠키/Bearer 인증·CSRF·편집 잠금 헤더 문서와 실제 dependency 검사 강화.
- `finish/revoke`의 필수 `{}` 본문 처리 보완.
- WS preview에 전체 Placement 구조와 REST 공통 공간 검증 적용. preview는 DB에 저장하지 않음.
- 같은 사용자의 다른 탭 종료가 편집 중인 탭의 잠금까지 해제하던 문제 수정.
- 시뮬레이션을 `seed+r` 공통 프로필과 0.5초 tick의 실제 점유·대기·감상·퇴장 처리에 맞추고,
  얇은 벽이 격자 사이에서 장애물로 잡히지 않던 문제 수정.
- 시뮬레이션 전체 진행률과 worker의 2초 간격 DB 진행 갱신 보완.
- SQLite WAL 적용, 빈 DB Alembic 적용·ORM 차이 검사·백업/복구 테스트 추가.
- Runbook의 의존성 파일명을 실제 `backend/requirements.txt`에 맞춤.

## 5. A가 프론트에서 연결할 API

정확한 본문과 응답 타입은 `contracts/openapi.yaml`을 사용한다. 아래는 화면 연결을 위한 경로 요약이다.

| 프론트 기능 | API |
|---|---|
| 가입·로그인·현재 사용자·로그아웃 | `/api/auth/register`, `/api/auth/login`, `/api/auth/me`, `/api/auth/logout` |
| CSRF 토큰 | `GET /api/auth/csrf` |
| 전시 목록·생성·상세·수정 | `/api/exhibitions`, `/api/exhibitions/{id}` |
| 공개·최종 시안 | `/api/exhibitions/{id}/visibility`, `/api/exhibitions/{id}/final-layout` |
| 멤버·초대 | `/api/exhibitions/{id}/members`, `/api/exhibitions/{id}/members/{memberId}`, `/api/exhibitions/{id}/invitations`; 수락은 `/api/invitations/accept` |
| 공간 조회·저장·도면 분석 | `/api/exhibitions/{id}/geometry`, `/api/exhibitions/{id}/floorplans/analyze` |
| 업로드·검증 완료·읽기 URL | `/api/assets/uploads`, `/api/assets/{assetId}/complete`, `/api/assets/{assetId}/read-url` |
| 작품 목록·생성·제목 수정·삭제 | `/api/exhibitions/{id}/artworks`, `/api/exhibitions/{id}/artworks/{artworkId}` |
| 시안 목록·생성 | `/api/exhibitions/{id}/layouts` |
| 시안 복제·삭제 | `POST /api/layouts/{id}/duplicate`, `DELETE /api/layouts/{id}` |
| 배치 목록·저장·삭제 | `GET /api/layouts/{id}/placements`, `PUT/DELETE /api/layouts/{id}/placements/{artworkId}` |
| 2D/3D의 공통 서버 상태 | `GET /api/layouts/{id}/scene` |
| 실시간 편집 | WebSocket `/ws/exhibitions/{exhibitionId}` |
| 시뮬레이션 요청·진행·결과 | `/api/simulations/compare`, `/api/simulations/{runId}`, `/api/simulations/{runId}/results` |
| 공개 소개·동의 입장 | `GET /api/public/exhibitions/{id}`, `POST /api/visits/start` |
| 게스트 scene·로그·종료·철회 | `/api/visits/{sessionId}/scene`, `/api/visits/{sessionId}/events`, `/api/visits/{sessionId}/finish`, `/api/visits/{sessionId}/revoke` |
| 관측 비교 | `GET /api/exhibitions/{id}/observations/compare` |
| CSV·JSON 다운로드 | `GET /api/layouts/{id}/export.csv`, `GET /api/layouts/{id}/summary.json` |

### 인증과 오류 처리

- 회원 API는 세션 쿠키 방식이다. 프론트 요청은 `credentials: 'include'`를 사용한다.
- 회원의 상태 변경 요청에는 계약에 정의된 `X-CSRF-Token`을 보낸다.
- 배치 PUT에는 CSRF와 함께 `X-Edit-Lock`을 보낸다. endpoint별 필수 헤더는 OpenAPI를 따른다.
- 게스트 API는 동의 후 받은 `Authorization: Bearer <visitToken>`을 사용한다.
- `finish/revoke`는 `{}` JSON 본문을 보낸다. 회원 세션과 게스트 방문 토큰을 혼용하지 않는다.
- 409는 버전·공개 잠금·참조 중인 객체 등 상황별 `error.code`와 `details`를 보고 처리한다.
- 423은 잠금 없음/만료에 해당한다. draft 저장을 중단하고 서버 상태와 잠금을 다시 확인한다.
- 422 입력 오류도 공통 `ApiError` 구조다. 임의 성공 처리나 로컬 캐시만으로 저장 완료 표시를 하지 않는다.

### 2D·3D 공통 배치

1. 서버의 동일 `Artwork`와 `Placement`를 두 화면에서 사용한다.
2. 좌표는 meter 단위다. 별도 `3dPlacements`나 퍼센트 좌표 저장을 만들지 않는다.
3. 회화·사진은 `mode: wall`, 조각은 `mode: floor`의 전용 필드를 사용한다.
4. 선택/드래그 → 잠금 획득 → preview → 공통 REST PUT → 성공한 placement/version 반영 → 잠금 해제 순서로 연결한다.
5. 새 배치의 `expectedVersion`은 0, 기존 배치는 현재 `placement.version`을 사용한다.
6. 공개 상태 편집 거부와 모든 시안의 벽 참조 보호는 서버에서도 검사한다. UI에서는 원인과 배치 제거 안내를 표시한다.

### WebSocket 클라이언트

- 접속 후 `system.hello`의 protocolVersion을 확인하고 대상 시안을 `layout.subscribe`한다.
- 잠금 TTL은 20초이며 보유자는 8초 간격으로 갱신한다.
- preview는 최대 10Hz의 임시 표시다. 저장된 서버 상태로 취급하지 않는다.
- 확정 상태는 REST 성공 응답과 `placement.committed`의 버전을 기준으로 반영한다.
- 다른 시안의 Placement 이벤트를 현재 시안에 적용하지 않는다. lockToken을 다른 사용자에게 전달하지 않는다.
- 재연결하면 기존 token·draft를 그대로 저장하지 말고 `GET scene`으로 동기화한 뒤 재구독·재획득한다.
- 서버는 단일 Uvicorn worker를 전제로 한다.

### 파일·관람·분석 화면

- 파일은 upload ticket → presigned PUT → complete → 작품 등록/조회 순서다.
  실제 S3가 아직 연결되지 않아 mock 성공을 실 업로드 완료로 표시하면 안 된다.
- 비회원은 공개 소개를 볼 수 있지만, 실제 scene은 명시적 동의와 유효 visitToken을 받은 뒤에만 요청한다.
- 시뮬레이션은 queued/running/completed/failed와 진행률을 표시하고 완료 전 결과를 만들지 않는다.
- 시뮬레이션에서 현재 조각은 장애물로 반영되며 감상 목표는 벽면 작품이다.
- 관측과 예측 히트맵 원시 수치는 아직 같은 시간 단위라고 단정하면 안 된다.
  모델 한계와 소표본의 탐색용 성격을 화면에 설명해야 한다.
- 출력은 전시 finalLayout과 별개로 사용자가 선택한 layout ID를 요청한다.

## 6. 전달 브랜치와 통합 방법

### 기존 B 개발 브랜치

아래 순서로 앞선 결과를 포함하는 누적 구조다.

| 순서 | 브랜치 | 당시 HEAD |
|---|---|---|
| 1 | `feature/b-core-api` | `cf7035d` |
| 2 | `feature/b-floorplan-analysis` | `8d31889` |
| 3 | `feature/b-simulation` | `247802f` |
| 4 | `feature/b-guest-visits` | `dadba87` |
| 5 | `feature/b-observations-export` | `f88b3d6` |
| 6 | `feature/b-ops-cloudwatch` | `86c84e9` |

### 최신 보완 브랜치

| 브랜치 | 포함 내용 | HEAD | PR 기준 |
|---|---|---|---|
| `fix/b-rest-contract` | REST 누락·검증·실제 계약 검사 | `9b40534` | `feature/b-ops-cloudwatch` |
| `fix/b-ws-contract` | 위 REST 수정 + WS 검증·잠금·복구 | `e46b624` | `fix/b-rest-contract` |
| `fix/b-simulation-ticks` | 시뮬레이션 후속 수정 | `d7c3a4d` | `feature/b-ops-cloudwatch` |
| `fix/b-storage-verification` | WAL·migration·복구·Runbook | `f15a8f1` | `feature/b-ops-cloudwatch` |
| `fix/b-export-verification` | A/B 실제 배치 출력 검증 | `e346495` | `feature/b-ops-cloudwatch` |

각 브랜치를 원격에 푸시하고 당시 로컬/원격 SHA 일치를 확인했다.
WS는 최신 REST를 일반 병합했으며 기존 커밋을 재작성하지 않았다.

A/B 통합 시:

- 기존 B 체인을 순서대로 검토하고, 사용자 승인 후 `develop` 병합 방식을 결정한다.
- 부모가 합쳐지기 전 새 PR의 base를 바로 develop으로 잡으면 기존 B 커밋이 함께 표시된다.
- 누적 체인에 squash/rebase merge를 섞으면 후속 PR에 과거 변경이 다시 나타날 수 있으므로 먼저 합의한다.
- 공유 계약이 같은 SHA인지, A가 다른 브랜치/클론에서 수정 중인지 확인한다.
- 현재 원격 develop과 WS 브랜치의 충돌 계산은 통과했지만, 이후 A 변경과의 무충돌을 보장하지 않는다.
- 보고서 작성 시 B 원본 작업 트리에는 기존 미커밋 파일이 남아 있다. 다른 사람의 작업을 reset하거나
  덮어쓰지 말고 별도 worktree/정리된 checkout에서 연동한다.

## 7. 로컬 연동 준비

**아래 명령은 선택한 백엔드 브랜치의 `backend` 폴더에서 실행한다.** 기존 가상환경이 있으면 재사용한다.
Python 3.12 기준이며 의존성 충돌 시 requirements를 임의 교체하지 말고 B와 확인한다.

```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
export MARU_DATABASE_URL=sqlite:///./maru.db
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

시뮬레이션 연동 시 같은 브랜치·동일 DB 설정으로 별도 터미널에서 실행한다.

```bash
cd backend
source .venv/bin/activate
export MARU_DATABASE_URL=sqlite:///./maru.db
python -m app.simulation.worker
```

- `/api/healthz`와 `/docs`로 로컬 서버를 확인한다. 문서가 표시되는 것만으로 기능 완료를 판단하지 않는다.
- 프론트는 상대 경로 `/api`와 `/ws`를 사용하고 Vite proxy를 연결한다. 구체적인 proxy 예시는 `docs/LOCAL_DEVELOPMENT.md` 참고.
- 기존 LOCAL_DEVELOPMENT의 `requirements.lock` 예시는 현재 저장소 파일과 다르다. 위의 실제 `requirements.txt`를 사용한다.
- 현재는 AWS 실제 자격증명/버킷 설정을 요구하지 않는다. S3 없는 환경의 업로드는 실서비스 검증 대상이 아니며
  A는 공통 fixture/mock로 화면을 개발한 뒤 B의 승인된 실제 S3 환경에서 다시 확인한다.

## 8. 테스트 결과와 증거

아래는 **2026-11-18 개발 검증 당시의 실행 결과**다. 이 문서 편집 때문에 백엔드 테스트를 다시 실행한 것은 아니다.

| 검증 대상 | 결과 |
|---|---|
| REST 수정 브랜치 | 122 passed, 2 xfailed |
| REST+WS 수정 브랜치 | 126 passed, 2 xfailed |
| 시뮬레이션 수정 브랜치 | 18 passed |
| DB·운영 검증 브랜치 | 13 passed |
| 출력 검증 브랜치 | 13 passed |
| 모든 수정 조합의 임시 검증 디렉터리 | **134 passed, 2 xfailed, 5 warnings** |
| 공통 계약·fixture 정적 검사 | 47 operations, 25 domain types PASS |
| 실제 REST 정상 호출/응답 검사 | **47/47 operation** |
| 프론트 `npm ci` | 성공 |
| 프론트 `npm run typecheck` | Missing script 오류 |
| 별도 프론트 `npm run build` | 성공 |

134개 결과는 `/private/tmp/maru-combined-verification`에서 수정 조합을 검사한 결과다.
이 디렉터리는 테스트용이며 제출된 단일 원격 통합 브랜치가 아니다.

2 xfail은 `finish/revoke` 계약에 invalid-body 422 응답 선언이 빠진 문제를 드러내는 검사다.
실제 서버의 본문 거부와 오류 응답 구조는 별도로 검사했다. 이를 해결된 항목으로 세지 않는다.
그 밖에 TestClient/httpx deprecation과 해당 계약 공백 경고가 있다.

검사 범위:

- 계약→실제 구현, 실제 구현→계약의 API operation 양방향 비교.
- 계약 보정 전 FastAPI 요청 스키마의 필수 필드·타입·범위·enum·wall/floor 분기 비교.
- 실행한 실제 HTTP 정상/오류 응답을 공통 JSON Schema로 검사.
- 보호된 회원 API의 무세션 거부, CSRF 및 편집 잠금 관련 오류 검사.
- 별도 SQLite 연결의 동시 잠금 경합, preview 비저장·공간 검증, 재연결 후 scene 일치.
- 임시 DB의 fresh Alembic 적용·ORM 차이 검사·백업·복구 무결성 검사.
- A/B 실제 배치의 CSV·JSON 좌표와 최종 시안 불변 검사.

모든 오류/역할/파일 형식 조합이나 실제 브라우저·AWS 환경을 전부 검증했다는 뜻은 아니다.

증거 파일:

| 위치 | 내용 |
|---|---|
| 이 문서 옆 `B-combined-operation-evidence.json` | API별 관찰 HTTP 상태와 정상 호출 여부 |
| 이 문서 옆 `B-branch-manifest.json` | 브랜치 HEAD, PR 기준, 커밋 목록 |
| REST 브랜치 `docs/test-results/REST-contract.md` | REST 계약 검사와 경계값 근거 |
| WS 브랜치 `docs/test-results/AT-09.md`, `AT-10.md` | 잠금 경쟁·재연결 검사 |
| 시뮬레이션 브랜치 `docs/test-results/AT-14.md`, `AT-15.md` | 재현성·모델·로컬 성능 |
| 출력 브랜치 `docs/test-results/AT-18.md` | A/B CSV·JSON 검사 |
| DB 브랜치 `docs/test-results/AT-19.md` | 로컬 migration·복구 검사 |

로컬 성능 측정은 작품이 배치된 공통 fixture로 100명×2시안×10반복, seed=42,
macOS arm64/Python 3.12.16에서 **2.151초**였다. EC2 사양·성능·실제 군중 정확도 근거로 사용하면 안 된다.

## 9. A와 B가 함께 결정하거나 추가 검증할 항목

| 우선순위 | 항목 | 다음 조치 |
|---|---|---|
| P0 | 프론트 필수 검사 | A가 typecheck script를 준비하고 npm ci/typecheck/build 연속 성공 확인 |
| P0 | 실제 2D↔3D 편집 | 공통 scene/Placement를 연결해 회화 높이·회전·크기, 조각 위치·크기, 저장 후 재조회 확인 |
| P0 | 실제 협업 | 두 계정·두 브라우저/기기로 동시 잠금, preview/commit, 단절·재연결, 권한 회수·공개 전환 확인 |
| 공동 계약 | finish/revoke 422, S3 503 문서 | REST 브랜치 ADR-0001 검토 후 A+B 승인, 전용 계약 브랜치에서 원자 수정 |
| 공동 계약 | 일부 token/ID 제한과 optional-session 문서 | 소비 UI·타입 영향과 구체적 제한을 합의. 임의 필드/범위 추가 금지 |
| B 정책 구현 | 로그인 429 | 기준 시간·횟수·식별 키·저장 정책 합의 후 구현/검사 |
| P0 | 실제 S3·AWS 배포 | 사용자 배포 승인 후 B가 권한·예산·private bucket·CORS·EC2·HTTPS/WSS 확인 |
| P0 | 배포 후 저장·복구 | 실제 Lab 중지/재개, DB 및 S3 파일, 외부 두 기기 재접속 검사 |
| P1 | 시뮬레이션 목표·비교 단위 | 조각 감상 목표 정의와 관측/예측 히트맵 시간 단위 정규화 검토 |

공유 계약 제안은 `fix/b-rest-contract`의 `docs/ADR/ADR-0001-contract-gaps-proposal.md`에 있다.
공통 계약 변경에는 A와 B 두 사람의 승인 기록이 필요하다. AI나 한 사람의 판단으로 기존 계약을 바꾸지 않는다.

AWS 실제 리소스는 아직 생성·연동·배포하지 않았다. 지금 A가 콘솔을 설정할 필요는 없다.
배포 승인 시 B가 사이트·메뉴·입력값·성공 확인법·오류 확인 사항을 단계별로 안내하고 실제 결과를 확인한다.
CloudWatch 설정 파일이 있다는 사실은 실제 권한이나 로그 수집 성공을 의미하지 않는다.

## 10. 첫 공동 연동 검증 순서

1. A/B의 기준 브랜치·공통 계약 버전과 합칠 수정 범위를 확인한다.
2. 두 계정을 만들고 전시 생성 → 초대 수락 → owner/edit/view 접근을 확인한다.
3. 공통 fixture로 2D와 3D에 같은 scene을 표시한다. 실제 업로드는 S3 환경 준비 후 별도로 검증한다.
4. 2D에서 저장한 wall 배치를 3D에서, 3D에서 저장한 floor/높이/크기를 2D에서 확인한다.
5. 두 사용자가 같은 작품을 선택해 한 명만 잠금을 받고, 상대 화면에 preview와 확정값이 반영되는지 확인한다.
6. B 시안에만 배치가 남아 있어도 해당 벽 수정이 409인지 확인한다. 모든 관련 배치를 제거한 뒤에는 수정 가능해야 한다.
7. 네트워크 단절·재접속 후 GET scene으로 복구하고 오래된 expectedVersion 저장이 거부되는지 확인한다.
8. 공개 전환 후 편집 차단, 미동의 guest scene 거부, 동의 토큰 관람·철회를 확인한다.
9. 선택한 A/B 시안의 CSV·JSON이 서로 올바른 좌표를 출력하고 finalLayout이 바뀌지 않는지 확인한다.
10. 프론트 필수 검사와 백엔드 pytest, 이후 실제 AWS·HTTPS/WSS·재시작 수용 기준까지 증거를 남긴다.

## 부록. 최신 보완 커밋 및 변경 파일 목록


### fix/b-rest-contract

```text
5cd821d fix: align REST validation and artwork operations with v3 contract
dded573 test: verify live routes request schemas and HTTP response contracts
5602177 docs: record unresolved shared contract approval items
8a3381f fix: reject JSON type coercion and preserve invitation acceptance on SQLite
59f578e test: exercise every REST operation and publish contract evidence
9b40534 test: retain named wire fields in request schema comparisons
```

변경 파일(PR 기준):

```text
backend/app/api/assets_artworks.py
backend/app/api/exhibitions.py
backend/app/api/floorplans.py
backend/app/api/geometry_layout.py
backend/app/api/invitations.py
backend/app/api/visits.py
backend/app/main.py
backend/app/schemas.py
backend/app/security.py
backend/tests/conftest.py
backend/tests/contract_support.py
backend/tests/test_api.py
backend/tests/test_api_workflow.py
backend/tests/test_rest_contract.py
docs/ADR/ADR-0001-contract-gaps-proposal.md
docs/test-results/REST-contract.md
docs/test-results/REST-operation-evidence.json
```

### fix/b-ws-contract

```text
6bb4a7a fix: validate preview geometry and release only connection-owned locks
880c083 test: cover concurrent locks previews disconnect and scene recovery
2a014e2 fix: integrate parent REST contract validation into WS fixes
9f83c8c test: integrate final parent REST audit checks
e46b624 test: verify WS isolation public locking and recovery evidence
```

변경 파일(PR 기준):

```text
backend/app/api/geometry_layout.py
backend/app/ws/hub.py
backend/tests/test_ws_contract.py
docs/test-results/AT-09.md
docs/test-results/AT-10.md
```

### fix/b-simulation-ticks

```text
0472184 fix: simulate occupancy dwell and waiting on the shared tick clock
5072b36 test: verify seeded profiles tick waits wall blocking and benchmark
d7c3a4d docs: record simulation contract evidence and local timing
```

변경 파일(PR 기준):

```text
backend/app/simulation/engine.py
backend/app/simulation/worker.py
backend/tests/test_simulation.py
backend/tools/benchmark_simulation.py
docs/test-results/AT-14.md
docs/test-results/AT-15-local-benchmark.json
docs/test-results/AT-15.md
```

### fix/b-storage-verification

```text
48d378a fix: enable SQLite WAL and verify migrations and snapshot recovery
f15a8f1 docs: align deployment dependencies and record local recovery evidence
```

변경 파일(PR 기준):

```text
backend/app/database.py
backend/tests/test_storage.py
docs/AWS_RUNBOOK.md
docs/test-results/AT-19.md
```

### fix/b-export-verification

```text
7544626 test: verify populated AB CSV and JSON exports preserve layout state
e346495 docs: record populated layout export acceptance evidence
```

변경 파일(PR 기준):

```text
backend/tests/test_exports.py
docs/test-results/AT-18.md
```

