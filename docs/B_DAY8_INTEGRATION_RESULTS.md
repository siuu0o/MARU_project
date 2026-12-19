# B Day 8 백엔드 통합·검증 결과

작성일: 2026-11-18 / 담당 B / 범위: B 백엔드 통합만.
A 프론트 병합·실제 프론트/백엔드 연동·AWS 작업은 수행하지 않았다.

## 통합 환경과 이력

- 브랜치: feature/b-day8-integration
- worktree: /private/tmp/maru-day8-integration
- 기준: origin/develop @ 2182344ecb77edb31d91ea2e32f90022c4cde8dd
- 기능 병합 후 HEAD: f5aac7e602999c0ddd18c8250532da22a2c4c847
- 원격 재조회와 fetch 결과: 사전 보고와 동일. 이전 임시 조합 worktree를 기준으로 사용하지 않음.
- 기존 B 6개 기능과 REST가 WS의 조상임을 확인하고 중복 개별 병합/cherry-pick하지 않음.
- 네 번 모두 --no-ff 일반 merge. 충돌 없음. 코드 수정/이력 재작성 없음.

| 순서 | source branch | source SHA |
|---|---|---|
| 1 | fix/b-ws-contract | e46b624f88a0eecd59c01b7653f8b77214da86a7 |
| 2 | fix/b-storage-verification | f15a8f1ccd13be31b37ff51c14e82578b4e0a650 |
| 3 | fix/b-simulation-ticks | d7c3a4dde6d5a8fbd88cfaefc2ac7b8022b4e69c |
| 4 | fix/b-export-verification | e346495be99e557df544e18cee789838d1e294f1 |

```text
d51f2d5 2182344 e46b624 merge: integrate B core REST and WebSocket work
4ee95fa d51f2d5 f15a8f1 merge: integrate B SQLite recovery verification
2233861 4ee95fa d7c3a4d merge: integrate B simulation tick fixes
f5aac7e 2233861 e346495 merge: integrate B layout export verification
```

이후 검증 문서·출력은 별도 docs 커밋으로 기록한다. 최종 제출 HEAD는 브랜치 log에서 확인한다.

## 실행 검증

기존 backend/.venv의 Python 3.12 환경을 재사용했다. 통합 worktree의 backend를 cwd로 실행했으며,
기존 원본 소스를 테스트한 것이 아니다. 의존성 변경/설치는 하지 않았다.

| 항목 | 실행/근거 | 결과 |
|---|---|---|
| 백엔드 전체 | pytest -q | 134 passed, 2 xfailed, 5 warnings / 6.74초 |
| 정적 계약·fixture | python tools/check_contracts.py | 47 operations, 25 domain types PASS |
| 실제 등록 REST 경로 | native get_openapi, app.openapi 계약 overlay 우회 | 47/47, 누락0/추가0 |
| 실제 HTTP 응답 | 전체 테스트의 TestClient 응답을 공유 schema로 검사 | 47/47 operation 정상 호출 검사 |
| REST | test_api/test_api_workflow/test_rest_contract | 정상 경로·인증·경계값·오류 응답 검사 통과 |
| WebSocket | test_ws_contract 및 기존 WS 테스트 | 경합·preview·만료/해제·탭 종료·재연결·stale version 검사 통과 |
| migration chain | alembic heads/history | 단일 head 949928de1d74 |
| 실제 fresh DB migration | test_storage.py의 upgrade head 및 alembic check | 통과, ORM drift 없음 |
| WAL 백업·복구 | test_storage.py의 SQLite backup, row/FK/integrity 비교 | 통과, 임시 DB만 사용 |
| 빈 DB downgrade 왕복 | test_storage.py | base → head 재적용 통과 |
| 기존 검증 결과 비교 | 이전 134 passed, 2 xfailed, 5 warnings와 비교 | 동일 |
| 백엔드 코드 비교 | 이전 임시 조합본과 모든 추적 backend 파일 바이트 비교 | 차이 없음 |
| 계약·fixture | 확정 ZIP과 바이트 비교 | 변경 없음 |

2 strict xfail은 finish/revoke 계약의 invalid-body 422 응답 선언 누락이다.
서버의 본문 거부·ApiError 형식은 별도 테스트에서 통과한다. 공동 승인 없이 계약을 바꾸거나
xfail을 삭제해 완료로 숨기지 않았다. 경고는 해당 공백과 TestClient/httpx deprecation이다.
모든 오류/사용자/파일 조합, 프론트 UI, 실 S3, 외부 두 기기, AWS 배포의 검증을 뜻하지 않는다.

결과 파일:
- test-results/B-day8-integration-pytest.txt: 실제 pytest 출력
- test-results/B-day8-integration-routes.json: native 라우트 목록
- test-results/B-day8-integration-operations.json: operation별 실제 HTTP 상태

## 원본 보존과 제외 범위

원본 worktree는 feature/b-ops-cloudwatch @ 86c84e9에 그대로 있다.
시작 때 기록한 상태와 비교해 branch/HEAD/status/binary diff/미커밋 파일 17개 SHA-256이 모두 같다.
.gitignore와 기존 backend 변경, untracked 보고서, .DS_Store를 수정·stage·정리하지 않았다.
기존 다른 worktree도 수정하지 않았다.

- frontend/**와 .nvmrc는 origin/develop과 동일. A 커밋은 포함하지 않음.
- local develop/main은 변경하지 않음. 원격 develop/main으로 push/merge하지 않음.
- 기존 브랜치 삭제, force push, rebase/reset/stash, 커밋 재작성 없음.
- AWS 리소스·배포·비용 변화 없음.

## 다음 단계 준비 상태

B 결과 전체를 포함한 단일 통합 브랜치가 준비되었고 백엔드 검증을 통과했다.
따라서 다음 단계의 A 프론트 병합 기준으로 사용할 수 있다. 실제 연동 성공 판정은 아직 아니다.

다음 단계 승인 후 확인할 사항:
1. A의 회원가입/로그인 선행 CSRF 조회와 B 비로그인 401 차이를 A 수정본으로 해결/검증.
2. Node 24.22.3 이상(<25), npm 11.19.1 및 브라우저 검사 환경 준비.
3. A 브랜치 병합 후 npm ci/typecheck/build/test, 실제 B 서버를 통한 P0 연동 검사.
4. 공유 계약 공백·로그인429 정책 및 나머지 P1 모델 과제는 기존 ADR/보고서대로 관리.

이번 단계에서 사용자가 직접 수행할 설치·콘솔·Git 정리 작업은 없다.
A 병합과 실제 연동은 별도 지시 전까지 진행하지 않는다.
