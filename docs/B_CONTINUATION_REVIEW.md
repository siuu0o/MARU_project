# MARU 팀원 B 인수인계 검증 및 개발 결과

2026-11-18 · 담당 B · 공통 계약 v3.0 유지 · AWS 리소스/배포/비용 변화 없음.

## 판정

기존 구현을 재작성하지 않고 인수인계의 미커밋 REST/WS 수정을 검토해 별도 worktree에서 이어갔다.
백엔드 로컬 수정·검증은 아래 브랜치로 제출한다. **전체 프로젝트/Day 8/출시 완료를 선언하지 않는다.**
모든 수정 조합의 임시 worktree에서 `pytest -q` **134 passed, 2 xfailed, 5 warnings**.
2 xfail은 공유 계약의 finish/revoke 422 누락이며, 실제 본문 거부·오류 shape 검사는 별도로 통과했다.
47 operation 모두 정상 HTTP 응답을 실행하고 공통 JSON Schema로 검증했다.
모든 오류/권한/파일 변형 조합을 완전히 검사했다는 뜻은 아니다.

프론트: 원본 디렉터리에서 `npm ci` 성공, `npm run typecheck`는 Missing script 오류,
별도 `npm run build` 성공. 필수 세 명령 연속 gate 실패이므로 통합 완료 아님.
A 코드/계약/fixture는 수정하지 않았다.

## 패키지와 인수인계 대조

- ZIP의 AGENTS, MASTER_PLAN, contracts 3종, fixtures, LOCAL_DEVELOPMENT, 계약 검사 도구는 저장소와 바이트 동일.
- 패키지 README는 저장소 docs/MARU_v3_contract_README와 대응. 루트 README는 프로젝트용이며 Runbook은 기존 B 운영 내용이 추가됨.
- reference의 원본 프론트/이전 기획은 참조 자료로만 취급. localStorage·데모 수치를 기술/실험 근거로 사용하지 않았다.
- 최초 실제 작업 트리 `pytest -q`: 12 passed. 실제 계약 검사 강화를 통해 누락과 결함을 추가 검출했다.
- baseline HEAD 자체는 작품 PATCH/DELETE가 없어 45/47, 인수인계 작업 트리는 해당 두 route가 있으나 전용 테스트가 없었다.
- 기존 Day 1–8 관련 auth/권한/geometry/layout/artwork/scene/WS, 후순위 분석·관람·worker 코드 존재를 확인.
  코드 존재와 수용 완료는 구분한다. AWS, 프론트 2D/3D, 외부 두 기기 협업은 미검증.

## 최초 Git 상태와 보존

현재 IDE 원본 worktree는 계속 `feature/b-ops-cloudwatch` @ `86c84e9`다.
원본의 `.gitignore` 16줄 추가, backend 미커밋 11개 파일, untracked docs/HANDOFF_TO_SOL.md를
수정/stage/reset/stash하지 않았다. npm 설치/빌드로 프론트 추적 파일 변경도 없다.
새 코드는 /private/tmp/maru-* worktree와 원격 새 브랜치에서 확인해야 한다.
원본 미커밋 내용을 정리하기 전 그 디렉터리에서 무작정 git switch/reset하지 않는다.

`git fetch origin` 성공 후 확인한 기존 브랜치:

| 순서 | 브랜치 | SHA |
|---|---|---|
| 1 | feature/b-core-api | cf7035d |
| 2 | feature/b-floorplan-analysis | 8d31889 |
| 3 | feature/b-simulation | 247802f |
| 4 | feature/b-guest-visits | dadba87 |
| 5 | feature/b-observations-export | f88b3d6 |
| 6 | feature/b-ops-cloudwatch | 86c84e9 |

모두 앞 브랜치를 포함하는 누적 이력이며 기존 원격과 일치했다.
local develop=21d84c3, origin/develop=2182344: local이 2커밋 뒤(별도 선행 커밋 없음).
origin/develop...최초 HEAD=1/9: 원격 develop의 project-setup merge commit만 HEAD에 없고 B 커밋 9개가 앞선다.
원격 main=15f1c58, project-setup=773f8ef. main 초기 커밋에는 다른 작성자가 있으며,
최신 원격에서 A 기능 브랜치/기능 변경은 확인되지 않았다. 미푸시·다른 클론 작업은 별도 확인 필요.

`git merge-tree --write-tree origin/develop fix/b-ws-contract` 충돌 없음 확인.
이는 현재 원격 상태의 계산 결과일 뿐 미래 A 변경과의 무충돌 보장은 아니다.
실제 develop merge/강제 push/기존 브랜치 삭제/커밋 재작성은 수행하지 않았다.

## 제출 브랜치와 테스트

| 새 브랜치 | PR 기준 | HEAD | 해당 worktree pytest | 범위 |
|---|---|---|---|---|
| fix/b-rest-contract | feature/b-ops-cloudwatch | 9b40534 | 122 passed, 2 xfailed | REST·실제 계약 검사 |
| fix/b-ws-contract | fix/b-rest-contract | e46b624 | 126 passed, 2 xfailed | WS·잠금·복구 |
| fix/b-simulation-ticks | feature/b-ops-cloudwatch | d7c3a4d | 18 passed | 시뮬레이션 |
| fix/b-storage-verification | feature/b-ops-cloudwatch | f15a8f1 | 13 passed | DB·Runbook |
| fix/b-export-verification | feature/b-ops-cloudwatch | e346495 | 13 passed | CSV·JSON 출력 |

모두 일반 push 후 로컬/원격 SHA 일치 확인. 문서 브랜치 feature/b-handoff-review는 ops 기준 문서만 포함한다.
WS에는 최신 부모 REST 변경을 일반 병합했다. 이력을 보존하며 중복 cherry-pick하지 않았다.
독립 simulation/storage/export는 ops 기준이므로 서로의 기능 커밋을 포함하지 않는다.

## 기능별 변경과 계약 증거

| 요구사항 | 변경/테스트 근거 | 남은 범위 |
|---|---|---|
| 작품 PATCH·미배치 DELETE | assets_artworks, ArtworkPatch; 빈 제목/타 전시404/권한/공개잠금, 다른 B 시안 배치409·DB불변, 삭제204 | S3 원본 보관/삭제는 기존 정책 유지 |
| 전시 null, wall/floor 입력, 문 범위, 초대1–7일 | schemas, discriminated union+extra forbid; native schema 전체 비교, 경계·오류 shape 검사 | 임의의 token/ID 길이 제한 추가 안 함 |
| 업로드 MIME·크기 | 목적별 이미지8MiB/GLB15MiB, octet-stream 거절, mock S3 init/complete/read-url | 실 S3/CORS/URL 만료·권한 미검증 |
| 보안/OpenAPI | 실제 dependency·header 검사, maruSession/visitorBearer, 문서 ref self-contained, ApiError.details 필수 객체, 모델 검증 ctx 직렬화 | ADR의 문서/정책 공백 |
| 타입 coercion | 캐시된 native JSON Schema wire 검사 후 Pydantic; 숫자 문자열·bool을 정수로 수용하지 않음 | 모든 가능한 입력 조합 검증은 아님 |
| 초대 수락500 | SQLite naive/aware datetime ORM 동기화 오류 제거; 원자적 consume 유지; 성공/만료/재사용 HTTP | 이메일 검증은 기존 범위 밖 |
| WS preview | wall/floor 전체 payload 및 REST와 공통 공간 충돌 검사; DB 쓰기 없음 | 실제 A의 드래그 UI 미검증 |
| WS lock/reconnect | 별도 SQLite 연결 경쟁, 만료/갱신/해제, 다른 시안 격리, 다른 탭 종료 보호, 소유 연결 종료 정리, stale409/무잠금423/scene복구 | 네트워크 두 기기·지연·부하 미검증 |
| 시뮬레이션 | default_rng(seed+r) 반복당 공통 catalog 프로필 1회, 실시간 점유/heat 분리, tick0.5, alpha2, 대기/우회/dwell/퇴장, 얇은 벽 grid 보완, 전체 progress 단조/2초 DB 갱신 | 조각은 장애물이며 감상 목표는 벽면 작품. 목표 정의·관측 heat 단위 정규화 추가 검토 |
| 출력 | A/B 모두 회화·조각 배치, CSV BOM/한글/쉼표/줄바꿈·좌표, JSON 해당 시안, finalLayout 불변 | A의 다운로드 UI 미검증 |
| DB·운영 | fresh Alembic head/check, WAL, backup API/복구 row exact·FK·integrity 검사, 빈 DB downgrade 왕복; requirements.txt Runbook 정렬 | AWS Lab 중지/재개·S3 복구 미검증 |

수용 증거 위치(각 해당 브랜치):
- REST: docs/test-results/REST-contract.md, REST-operation-evidence.json
- WS: docs/test-results/AT-09.md, AT-10.md
- simulation: docs/test-results/AT-14.md, AT-15.md, AT-15-local-benchmark.json
- export: docs/test-results/AT-18.md
- storage: docs/test-results/AT-19.md

모든 조합: /private/tmp/maru-combined-verification (detached, 테스트용 patch 적용, 배포/통합 브랜치 아님).
`cd backend && <원본 backend/.venv>/bin/pytest -q` → 134 passed, 2 xfailed, 5 warnings (6.55초).
정적 `tools/check_contracts.py` → 47 operations, 25 domain types PASS.
로컬 benchmark 100×2×10=2.151초, macOS arm64/Python3.12.16. EC2 측정값 아님.
조합의 operation별 실제 응답 증거: 이 문서 옆 B-combined-operation-evidence.json.

## 승인/미검증 항목과 우선순위

1. **P0 통합 gate:** A가 frontend typecheck script와 실제 2D/3D·WS 흐름을 구현/검증해야 한다.
2. **공유 계약 공동 승인:** REST 브랜치 docs/ADR/ADR-0001-contract-gaps-proposal.md 검토.
   finish/revoke 필수 body지만 422 문서 누락(2 strict xfail), S3 503 미문서화,
   csrf/공개·내 전시 optional session 표현, 일부 token/ID 길이 제한 부재.
   contracts/fixtures 수정은 A+B 승인 후 전용 계약 브랜치에서 원자적으로 수행한다.
3. **Login 429:** 계약에 있으나 threshold/기간/키(IP/계정)/저장·리셋 정책 없음.
   임의 rate-limit 수치를 넣지 않았다. 정책 확정 후 구현·429 테스트 필요.
4. **P0 배포:** 현재 AWS 실제 권한/리소스/예산/HTTPS-WSS/재시작 gate 미검증. 배포 승인 후 순차 검증.
5. **P1 모델:** 조각 감상 목표와 관측/예측 heatmap의 시간 단위 정규화 검토.
   simulation counts는 occupied cell tick 누적이며 관측은 위치 이벤트 수여서 원시 수치를 동일 단위로 단정하지 않는다.
   현재 output API 키는 보존. 모델 한계를 숨기지 않고 실제 군중 예측/안전 정확도를 주장하지 않는다.

## 사용자가 직접 수행할 일과 시점

**지금 AWS 콘솔 작업은 없다.** IAM 생성/확장, bucket·EC2 생성, 실제 배포를 요청/실행하지 않았다.

지금 필요한 계약 검토:
- 목적/이유: API 소비자인 A와 B의 공동 계약을 AI가 바꿀 수 없어 두 사람 결정이 필요하다.
- 위치: GitHub siuu0o/MARU_project → 브랜치 fix/b-rest-contract → docs/ADR/ADR-0001-contract-gaps-proposal.md.
- 순서: 두 사람이 각 제안의 status/의미/제한을 검토 → 승인 또는 수정 의견을 PR/ADR에 기록.
- 설정값: 새 경로/필드 없음. 위 422/503 오류 문서와 token 길이·429 정책은 명시적 값/의미 합의 필요.
- 완료 확인: 두 명의 승인 기록과 전용 계약 변경 PR의 tests/types 일치. B의 단독 승인만으로 완료 처리하지 않는다.
- 오류/불일치: A mock/generated type/브라우저 소비와 다른 부분을 ADR에 적고 기존 계약을 유지한다.

회의/PR 시점:
- GitHub → Pull requests → New pull request → **base/compare를 아래 순서로 선택** → Files changed에서 기능 범위 확인.
- 기존 B 체인은 core→floorplan→simulation→guest→export→ops 순서로 검토. 승인 후 merge 여부는 사용자 결정.
- 새 수정은 위 표의 base를 사용한다. 부모 병합 전 develop을 base로 바꾸면 누적 기존 B 코드가 표시된다.
- 누적 체인에 squash/rebase merge를 섞으면 부모 SHA 관계가 사라져 후속 PR에 과거 코드가 다시 나타날 수 있다.
  현재 이력을 보존하는 merge 방식/순서를 팀에서 승인하고 기존 브랜치를 임의 재작성하지 않는다.
- A가 별도 클론에서 작업 중인지, 기준 SHA와 공통 계약 버전이 같은지 확인. 작업을 덮어쓰는 checkout/reset 금지.

실제 AWS 배포 승인 시:
- 수업 Learner Lab → 예산·세션·허용 region/기존 role·서비스부터 확인.
- 확인된 화면 기준으로 private S3/instance profile/EC2·SG/환경/migration/API·worker/HTTPS-WSS를 한 단계씩 안내한다.
- 각 단계에서 사이트·메뉴/버튼·입력값·선택 옵션·성공 확인법·오류 원인을 구체화하고 화면/출력 확인 후 진행한다.
- 실제 권한이 확인되지 않은 서비스 사용 가능/CloudWatch 수집 성공/비용을 추측하지 않는다.

A 통합에서는 meter Placement 하나, 공통 PUT/expectedVersion/X-CSRF/X-Edit-Lock,
public 서버 잠금, 유효 consent visitToken, 재연결 GET scene, 단일 Uvicorn worker를 유지한다.

## 커밋 및 변경 파일 목록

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

