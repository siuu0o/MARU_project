# Day 8 Mac 재검증과 배치 API 준비 결과

2026-11-21 · 담당 B · 전달 대상 A와 B

Mac Chrome에서 수정된 raycast 검사3개와 전체 fixture E2E10개가 통과했다.
B 배치 API는 기존 서버 검사를 재사용하고 A/B Scene 독립성 검사를 보강해 확인했다.
A가 수행하는 실제2D 화면 연동 결과는 별도로 받아야 하므로 Day7–8의 실제 두 기기 통합 게이트 전체를 완료로 판정하지 않는다.

## Git 통합 상태

시작점은 feature/b-day8-integration의 a4a7e10607c4e217f57669cb5a422d965874145c였다.
원격 확인·fetch 후에도 동일했고 통합 worktree는 깨끗했다.

| 반영 항목 | 브랜치와 source SHA | 통합 merge |
|---|---|---|
| A 3D 준비 상태 검사 | fix/a-3d-placement-readiness · b241cc6f9bbfd6b1ce0703572df014da3ab5e67d | 6d65323 |
| B 실서버 검증 도구와 기록 | feature/b-live-exhibition-smoke · 2d94ec92f05f928c565c49a2fbddce0e24e1b854 | 68f6de6 |
| B API 검사 보강 | feature/b-placement-api-readiness · a4a46f05d390c5ebdb68ce13256e13a37229d5e0 | c46264e |

세 번 모두 이력을 보존하는 일반 merge로 반영했으며 충돌은 없었다.
기존 A 하위 브랜치나 B 기능 커밋을 중복 cherry-pick하지 않았다.
검증한 기능 merge HEAD는 c46264e3f7e484b2ecdeef68c3531f0e0aa1e566이며, 이후 결과 기록은 별도 문서 커밋으로 저장한다.

A의 readiness 브랜치는 auth 수정6c8547b를 포함하고, 그 아래 P0·Node24·결과 문서도 모두 포함한다.
이번 추가 변경은 테스트 준비 조건과 Chrome 선택 설정이며 앱 기능 코드는 기존 통합본과 같다.

B live-smoke 브랜치는 backend/tools 검증 도구2개와 실행 증거만 담고 있어 전체 두 커밋을 보존해 병합했다.
그 안의 과거 초기 실패 기록은 검증 도구의 label 탐색 문제이며, 같은 브랜치의 final 결과가 성공 기록이다.
이번에는 이 실서버 도구를 재실행하지 않았다.

## A와 B의 기준 비교

A readiness와 시작 B 통합의 Git 공통 조상은6c8547b다. 시작 B에는 자체 병합·결과 커밋이 있으므로
두 브랜치의 HEAD 자체는 같지 않았지만 앱·서버·계약 내용은 같았다. 현재 통합에는 readiness 수정도 포함된다.

원격에는 feature/a-day10-integration @ 2aba0868a886709c7c6f95e257dbe667f22490fe도 있다.
이 브랜치는 readiness 이후 공개 소개 등 추가 프론트 기능을 포함하므로 이번 Day8 범위에서 제외했다.
해당 브랜치의 backend/app·migration·공유 계약·fixture·infra는 현재 B 통합과 같지만 프론트 기능은 다르다.
A의 실제2D 결과를 공유받을 때는 프론트 SHA와 실행한 백엔드 SHA를 함께 기록해야 한다.

## Mac 실행 환경과 결과

기존 /private/tmp/maru-stage3-runtime의 Node24.22.3/npm11.19.1을 재사용했다.
Chrome은 Mac에 설치된 브라우저를 사용했고 A 설정의 MARU_BROWSER_CHANNEL=chrome만 지정했다.
A의 기본 Edge 설정이나 테스트 기대값을 바꾸지 않았다.

| 명령 또는 검사 | 실제 결과 |
|---|---|
| npm ci | PASS,148개 설치 |
| npm run typecheck | PASS |
| npm run build | PASS,2.24초 |
| npm test | 14 passed |
| npm run test:e2e -- --grep '3D raycast' | 3 passed,15.4초 |
| 전체 npm run test:e2e | 10 passed,27.7초 |
| 배치 관련 기존 API/WS 테스트 모듈 | 6 passed |
| 검사 보강 후 전체 pytest -q | 134 passed,2 xfailed,5 warnings,9.72초 |
| tools/check_contracts.py | 47 operations,25 domain types,fixture PASS |
| 전체 백엔드 검사의 실제 HTTP 정상 응답 | 계약47개 operation 모두 실행·검사 |

기존 실패는 카탈로그 클릭 직후 비동기 lock.acquire/draft 생성 완료를 기다리지 않고 raycast를 수행하던
테스트 준비 조건 문제였다. A의 helper는 selected class, 버튼·inspector 활성 상태와 초기 좌표를 확인한 뒤 클릭한다.
즉시 grant,750ms 지연 grant,수동으로 grant를 보류한 조기 클릭 거부까지 Mac에서 통과했다.
실제 mouse raycast,좌표3m/4m 기대값과 expectedVersion=0을 유지했으며 skip/임의 sleep/기대값 완화는 없다.

브라우저 검사는 merge HEAD를 git archive로 복사한 /private/tmp/maru-nov21-browser에서 실행했다.
동일 의존성을 재사용하고 원본 A 설정·소스를 그대로 사용해 fixture 캡처 재생성이 통합 worktree의 추적 파일을 덮어쓰지 않도록 했다.
이10개는 fixture 기반 검사이며 실제2D UI–서버 통합이나 외부 두 기기 검증을 대신하지 않는다.

설치에는 기존 optional fsevents 설치 스크립트 경고,빌드에는 기존 대형 chunk 경고가 있다.
추가 스크립트 승인이나 의존성 변경으로 경고를 숨기지 않았다. 백엔드2 xfail은 기존 finish/revoke의422 계약 문서 공백이다.

## B 배치 API 확인 근거

아래는 FastAPI TestClient·SQLite 기반 서버 검사다. 파일 단계만 기존 mock S3를 사용하며 실제 S3 업로드 권한/CORS 검증은 포함하지 않는다.

| 준비 항목 | 실행 근거와 확인 값 | 판정 |
|---|---|---|
| 작품 등록과 Scene | test_upload_complete_artwork_and_layout_lifecycle: complete200 → Artwork POST201 → Scene GET200 | 통과 |
| 작품 단위 잠금 | 기존 WS acquire/renew/release·동시 SQLite 연결 경쟁 검사: granted1/denied1 | 통과 |
| PUT placement | 유효 lock/CSRF로 expectedVersion0 생성200,expectedVersion1 수정200·placement.version2 | 통과 |
| expectedVersion | 기존 stale PUT409 VERSION_CONFLICT,잠금 없는/만료 PUT423 검사 | 통과 |
| 저장 뒤 Scene | 새 offset3m·version2·응답 layoutVersion을 Scene에서 확인 | 통과 |
| A/B 독립성 | offset2m A를 복제 → A만3m로 수정 → B의 Placement와 layout version 전체가 이전 값 유지 | 통과 |
| 벽 참조 보호 | A 배치 삭제 후 B에만 남은 외곽 벽 높이 변경409 WALL_HAS_PLACEMENTS → B geometry·placement 불변 | 통과 |

기존 test_api_workflow.py의 시안 생명주기 테스트에20줄을 추가하고2줄을 조정했다.
작품 원본·복제·Scene·버전·B 참조 보호를 한 흐름에서 명시적으로 확인하는 검사 보강이며,
새 백엔드 기능 오류는 발견하지 못했다. backend/app과 A frontend/src는 수정하지 않았다.

## 보존 범위와 다음 확인

공통 contracts/fixtures는 확정 ZIP과 바이트 동일하다. 원본 B worktree의 HEAD·branch·status·binary diff와
미커밋 파일17개의 SHA-256을 시작 상태와 비교해 보존을 확인했다. develop/main과 기존 브랜치도 유지했다.
AWS 작업,실제2D 화면 실서버 E2E 중복 실행,Day10 기능 병합은 하지 않았다.

A에게 현재3D fixture 실패로 요청할 추가 수정은 없다.
A의 실제2D 결과에는 실행 프론트/백엔드 SHA,사용한 asset 준비 방식,PUT/Scene 좌표·버전,
A/B 독립성과 참조 벽409 결과를 함께 남겨 달라고 요청하면 된다.

사용자가 지금 설치하거나 콘솔에서 수행할 작업은 없다. 이번 최종 통합 SHA를 A에게 전달하고
A의 실제2D 결과를 공유받은 뒤 다음 단계를 결정하면 된다.

## 변경과 증거

- A 테스트 수정8개 파일은 원격 브랜치 내용을 일반 merge한 그대로다.
- B 추가 수정: backend/tests/test_api_workflow.py,커밋 a4a46f0.
- 재현 가능한 CLI 출력: docs/test-results/day8-mac-recheck/*.txt.
- 최종 백엔드 operation 기록: backend-operations-final.json.
- Mac 화면 캡처: chrome-editor-2d.png,chrome-editor-3d.png.
- 구조화된 결과와 source SHA: summary.json.

이전3단계의 Chrome7 passed/1 failed 기록은 당시 결과로 유지한다. 이번 Mac 재검증의 최신 결과는10 passed다.
