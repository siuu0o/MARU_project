# 실제 FastAPI·React 전시/시안 저장 검증 결과

작성일: 2026-11-18 / 담당 B / 검증 범위: 인증 스모크, 전시·시안 관리, SQLite 저장 유지.

## 기준과 보존

- 기준 통합 브랜치: feature/b-day8-integration @ a4a7e10607c4e217f57669cb5a422d965874145c.
- 원격 재조회 및 fetch 결과: 기준 동일. A의 기존 CSRF 수정(6c8547b)은 이미 포함되어 있어 재구현하지 않음.
- 제출 브랜치: feature/b-live-exhibition-smoke.
- worktree: /private/tmp/maru-live-exhibition-smoke.
- 통합 브랜치를 변경하지 않고 검증 도구와 증거만 별도 브랜치로 제출.
- frontend/**, backend/app/**, contracts/**, fixtures/**, infra/**는 기준 통합본과 동일.

## 실제 실행 구성

실제 React Vite 서버 → 같은 origin의 /api proxy → 실제 Uvicorn/FastAPI → 파일 SQLite.
mock server, page.route, request fulfill, 테스트 fixture 응답을 사용하지 않았다.

- Node: 기존 격리 환경 /private/tmp/maru-stage3-runtime/bin/node (24.22.3).
- Python: 기존 backend/.venv의 Python3.12 환경 재사용.
- 브라우저: 설치된 Chrome/headless.
- 실제 API: http://127.0.0.1:49819 / React: http://127.0.0.1:49820 (검증 종료 후 둘 다 종료).
- DB: /var/folders/99/c8j4y_9x09jgm5fmgqywvms40000gn/T/maru-live-exhibition-qzk2zihc/maru.db (이 검증 전용 새 DB, 원본/운영 DB 미사용).
- fresh Alembic upgrade head 후 실행. MARU_S3_BUCKET은 비워 두고 AWS metadata 접근도 비활성화.
- localhost HTTP용 MARU_COOKIE_SECURE=false. production HTTPS 쿠키 검증을 뜻하지 않음.

전시 생성 UI는 생성 후 2D 편집기로 자동 이동한다. 이번 요청에서 편집기/앱 WS를 제외하기 위해
전시 생성 POST만 로그인된 브라우저 세션의 실제 HTTP 요청으로 수행했다.
회원가입/로그인, 전시 관리 화면 조회, 새 시안 생성, 기본 정보 저장, 새로고침·목록 재진입은 실제 React UI로 수행했다.
따라서 이번 결과가 전시 생성 버튼부터 편집기까지의 전체 UI 검증을 뜻하지는 않는다.

## 최종 성공 흐름

| 순서 | 실제 수행 | 확인 결과 |
|---|---|---|
| 1 | 새 브라우저에서 React 회원가입 → 자동 로그인 | register201, login200, auth/me200 |
| 2 | 세션 쿠키와 전시 생성 POST·상세 조회 | HttpOnly/Lax 쿠키, POST201, GET200, 14×9m·version1 |
| 3 | React 관리 화면에서 빈 B 시안 만들기 | POST layouts201, A/B 버튼 표시 |
| 4 | React에서 전시 제목·설명 기본 정보 저장 | PATCH200, 실제 GET 응답에 새 값·version2 |
| 5 | 페이지 새로고침 → 내 전시 목록 → 관리 재진입 | 저장 제목·설명·B 시안 유지, 로그인 유지 |
| 6 | 누락/오류 CSRF 및 비회원 접근 | CSRF403, private404, 내 목록401, 비회원 쓰기401, 시안 수 불변 |
| DB 직접 확인 | 파일 SQLite SELECT, WAL/FK/integrity | 전시1개·시안2개, 저장값 일치, integrity ok |
| 서버 종료 뒤 확인 | SQLite 읽기 전용 연결 재조회 | 저장 제목·설명·version2·시안2개 유지 |

6개 브라우저/HTTP 단계와 DB 직접 검사가 최종 PASS했다.
세션/CSRF token과 비밀번호는 검증 결과 JSON에 저장하지 않았다. 임시 합성 테스트 계정만 사용했다.

증거상 전시 ID: de7fc930-fc4b-464b-be0e-47e582217a25  
기본 A 시안 ID: e463f763-5552-4566-aff4-fe1660eb04af  
새 B 시안 ID: f7eec359-9322-4e24-9305-603161e6e06a

최종 DB 값:

```json
{
  "exhibitionRow": [
    "MARU 실제 서버 49feb639 저장됨",
    "실제 FastAPI와 SQLite에 저장한 전시 설명",
    14.0,
    9.0,
    2
  ],
  "layoutRows": [
    [
      "e463f763-5552-4566-aff4-fe1660eb04af",
      "A안",
      1
    ],
    [
      "f7eec359-9322-4e24-9305-603161e6e06a",
      "B 실서버 49feb639",
      1
    ]
  ],
  "journalMode": "wal",
  "integrity": "ok",
  "foreignKeyViolations": 0
}
```

## 오류 및 실패 분석

최종 사용자 흐름에서 예상하지 않은 API 오류나 브라우저 JavaScript 오류는 없었다.
권한 확인용401/403/404는 의도한 거부 응답이다.

- 가입/로그인 전에 CSRF 조회를 요구하지 않는 기존 A 수정을 실제 브라우저에서 간단히 재확인했다.
- UI의 보호 쓰기에는 cookie/CSRF가 함께 전달되어201/200을 반환했다.
- 잘못된/누락 CSRF의 시안 생성은403 CSRF_INVALID이며 실제 DB에 추가 시안이 생기지 않았다.
- 비회원 private 조회404는 자원 존재를 숨기는 기존 동작이며 owner의 로그인 후 조회200과 구분했다.

초기 검증 도구 실행은 새로고침 뒤 textarea의 정확한 label 문자열을 찾는 assertion에서 중단됐다.
실제 화면과 DB에는 설명이 유지되어 있었다. DOM 확인 결과 wrapping label의 textContent가
`전시 소개` 뒤에 textarea 기본 내용을 포함했다. B 검증 도구의 label 탐색을 prefix로 보완했고,
새 DB로 전 단계를 재실행해 통과했다. A UI나 백엔드 기능은 수정하지 않았다.
초기 기록은 test-results/live-exhibition에, 최종 PASS는 test-results/live-exhibition-final에 보존했다.

## 제외 범위

- 2D/3D 편집 화면 진입·작품 배치 요청 없음.
- 앱 /ws 연결 0건, artworks/placements/edit_locks 행 각각0.
- Vite 개발 HMR용 연결은 별도 분류했다. 앱 협업 WebSocket/잠금/이벤트를 검증하지 않았다.
- 실제 S3, AWS, 공개 관람, 시뮬레이션, 외부 두 기기, HTTPS는 검증하지 않음.
- 기존 전체 pytest에는 WS 검사가 포함되어 있어 이번에는 재실행하지 않았다.
  이전134 passed/2 xfailed는 이전 단계 결과이며 이번 실서버6단계 결과와 구분한다.
- 기존3D 클릭 배치 E2E 실패는 이번 범위 밖이며 재검사/수정하지 않았다.

## 변경 파일과 재현

애플리케이션 수정 없이 B 검증 도구 두 개와 결과 문서/캡처/로그를 추가했다.

- backend/tools/run_live_exhibition_smoke.py: 새 SQLite migration, 실제 API/Vite 실행,
  브라우저 실행, SQL 검증, 시작한 서버 종료.
- backend/tools/live_exhibition_browser.cjs: 실제 Chrome/React 관리 흐름, 세션 HTTP,
  CSRF·비회원 거부, 새로고침과 목록 재진입, 앱 WS/배치 요청 미발생 확인.

저장소 root에서 backend venv를 활성화하고, 설치된 Node와 Chrome을 사용한다.
frontend 의존성은 해당 lockfile 기준으로 준비되어 있어야 한다.

```bash
python backend/tools/run_live_exhibition_smoke.py \
  --node /path/to/node \
  --browser chrome \
  --artifacts /path/to/new-evidence-directory
```

검증할 때마다 별도 임시 SQLite DB를 만든다. 환경 파일이나 기존 DB를 덮어쓰지 않는다.
실행 중 임시 서버와 브라우저가 필요하며, 종료 시 본 도구가 시작한 서버만 정리한다.

## 최종 판정 및 A 전달 사항

요청한 전시·시안 관리의 실서버 저장/재조회/새로고침 유지 범위는 통과했다.
인증 기능 중복 구현이나 B 애플리케이션 수정이 필요한 문제는 발견하지 못했다.
이번 범위에서 A에게 요청할 필수 기능 수정은 없다. label 탐색 중단은 검증 도구에서 보완했다.
전시 생성 UI의 편집기 이동, 2D/3D와 협업 WS는 별도 단계로 남긴다.

기존 통합 브랜치 및 원본 worktree의 미커밋 변경, develop/main과 공유 계약을 보존했다.
AWS 작업과 메시지 전송은 수행하지 않았다. 결과 브랜치를 일반 push한 뒤 멈춘다.
