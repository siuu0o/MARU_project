# Day 8 B 다중 사용자 WebSocket 실서버 검증

작성일: 2026-11-21 (Asia/Seoul)

**서로 다른 두 계정으로 미수정 FastAPI·파일 SQLite·실제 HTTP/WS를 연결해 협업 서버 흐름을 검증했다. 벽면·바닥 작품 각각의 잠금 경합, preview, commit, 해제, 버전 충돌, 연결 종료·재접속과 Scene 복구가 통과했다. React 협업 UI와 외부 두 기기 검증은 A의 다음 작업이며, 이 결과만으로 Day 8 전체 P0 게이트를 완료 처리하지 않는다.**

## 통합 기준과 이력

| 항목 | 확인 결과 |
|---|---|
| 시작 통합 기준 | `feature/b-day8-integration` @ `7cd6819bd1e676ba9a55187c6a09afdd83c40835` |
| A 최신 3D 결과 | `origin/fix/a-day8-3d-server` @ `2856c9c02f5be044316091aff2b6c9703e38b588` |
| A 실제 실행 checkout | `a65e2dd629e7df6f7e07fdfa46416e0897527842`. A 보고서·증거의 실행 SHA이며 문서 커밋 `2856c9c`와 구별 |
| A 브랜치 조상 | `7cd6819`를 이미 포함. 추가 3개 커밋은 검사 코드 `b83b00d`, 기준 merge `a65e2dd`, 증거 문서 `2856c9c` |
| B 3D 검증 브랜치 | `feature/b-3d-server-verification` @ `6920c4815d901bae2ab8c86ec07b5a8464036a3e`는 `7cd6819`에 이미 포함. 재병합하지 않음 |
| A 결과의 일반 merge | `7c8e15cd29bc083c1c4feb7117590d9a88ab484f`. 충돌 없음 |
| B 검증 브랜치 | 위 merge에서 분기한 `feature/b-live-ws-collaboration`, worktree `/private/tmp/maru-live-ws-collaboration` |
| **B 실제 서버 실행 SHA** | **`3ec19dd78108b3b65ecc47af8957c017062f25a9`**. `summary.json.sourceCommit`에 기록. 실행 도구 커밋이며 후속 문서·증거 커밋과 구별 |

A 변경 20개 파일은 3D 실서버 검사·로컬 저장소 대역·실행/타입 설정·문서·증거다. `frontend/src/**`, 생성 타입, `backend/**`, `contracts/**`, `fixtures/**`, `infra/**`는 시작 기준과 동일했다. B는 A 하위 브랜치나 기존 B 검증 브랜치를 중복 병합하지 않았고 cherry-pick하지 않았다. Day 10 제품 작업은 가져오지 않았다.

최종 문서 커밋을 포함한 통합 브랜치 HEAD는 작업 종료 응답과 `git rev-parse origin/feature/b-day8-integration`으로 확인한다. 실제 검증 SHA와 최종 통합 SHA를 서로 대체하지 않는다. 후속 통합은 이 검증 도구·결과만 추가하며 앱 코드는 동일하다.

## 실제 환경과 범위

- 기존 backend Python 3.12 환경, Uvicorn `app.main:app` **workers=1**, localhost 임의 포트. Alembic으로 새 파일 SQLite를 생성했다. 운영 DB·사용자 서버를 재사용하지 않았다.
- 서로 다른 두 계정이 실제 REST 가입·쿠키·CSRF를 사용한다. 소유자가 초대를 발급하고 다른 계정이 실제 수락한다. 인증 dependency·HTTP/WS 응답·잠금 처리·DB clock을 대역으로 바꾸지 않았다.
- 실제 클라이언트 두 스레드를 barrier에서 함께 출발시켜 같은 작품의 `lock.acquire`를 각각 독립 WS로 전송한다. 단일 worker 서버가 실제 도착 요청을 처리한다. 물리적 같은 시각 도착이나 여러 서버 worker의 성능 검사는 아니다.
- 두 계정 외에 다른 시안 구독을 확인하는 추가 WS 연결 1개를 사용한다. 별도 제3 계정이나 React 브라우저는 사용하지 않는다.
- PNG/GLB의 **ready Asset 메타데이터만** 임시 DB에 넣고 Artwork 등록부터 실제 API를 쓴다. 이번 B 검사는 파일 바이트·S3·GLB 렌더링을 검증하지 않는다. A의 별도 3D 결과는 실제 PNG/GLB 바이트와 로컬 저장소 대역을 사용했으며 역시 실제 S3 성공은 아니다.
- 실제 TTL 검사에서는 서버가 발급한 expiresAt까지 약 20초를 기다린다. DB 시각·만료 행을 수정하지 않는다. preview 재전송 검사는 10Hz throttle 구간 이후 같은 eventId를 보내 중복 억제를 확인한다.
- 원문 쿠키·CSRF·비밀번호·잠금/초대 토큰·초대 URL·서명 URL은 커밋 증거에서 제외하거나 마스킹했다. DB 파일 자체는 커밋하지 않는다. 실행 서버와 WS는 종료한다.

## 계약과 실제 증거의 연결

| 계약/흐름 | 실제 확인 |
|---|---|
| 초대·owner/edit/view | 비회원 Scene 404와 WS handshake 403 → view 초대 수락 → Scene 읽기 허용, acquire `FORBIDDEN`, PUT 403 → owner가 edit로 승격. 회원 목록 owner/edit 확인 |
| 연결·presence | 실제 `system.hello` v3.0 및 사용자 ID, `presence.snapshot/join/leave` 확인. 각 연결은 GET Scene 후 subscribe |
| WS-01 잠금 경합 | wall/floor 각각 3회, **총 6회 모두 grant 1 / denied 1 / DB lock 1**. denied의 holder ID와 실제 승자 일치, denied에 token 없음 |
| 잠금 갱신·소유권 | 실제 renew 성공. 패자의 다른 계정은 승자의 토큰을 알아도 PUT 423. 토큰이 없는 PUT도 423 |
| preview | 전체 PlacementDraft 계약 검증 후 상대 계정에 동일 draft 전달. 전후 Scene 불변. 동일 eventId 재전송으로 중복 preview가 생기지 않음 |
| REST와 committed | 최초 expectedVersion 0 → version 1. 이후 version 2/3/4로 증가. 실제 REST 결과와 두 구독자의 `placement.committed` 내용·layoutVersion 및 Scene이 일치 |
| 해제·WS-02 | 명시적 release를 양쪽이 수신, DB lock 0. 이전 토큰 PUT 423 |
| stale version | 유효한 새 잠금이 있어도 expectedVersion 0으로 기존 version 1 저장 시 **409 VERSION_CONFLICT + latestVersion 1**. Scene 불변, 새 committed 없음 |
| 연결 종료·WS-03 | 잠금을 보유한 연결을 release 없이 닫음 → 상대에게 unlocked·presence.leave → DB lock 0. 닫힌 연결의 토큰으로 PUT 423, 다른 계정은 즉시 acquire 가능 |
| 재접속·WS-06 | 상대가 오프라인일 때 version 3 저장. 재연결의 hello 후 GET Scene에서 놓친 version 3과 layoutVersion 복구, 이전 preview는 재전송되지 않음. 옛 토큰 423 → 새 토큰 재획득 → expectedVersion 3으로 version 4 저장·양쪽 commit 확인 |
| WS-04 시안 격리 | 같은 전시의 B 시안 구독 WS에는 A 시안 preview·commit·lock 이벤트 미전달. B 시안의 배치는 빈 상태 유지 |
| WS-05 eventId | throttle 100ms보다 긴 구간 뒤에도 동일 preview eventId 재전송이 추가 전달·DB 변경을 만들지 않음 |
| 실제 20초 TTL | 실제 만료 후 이전 토큰 PUT 423, 다른 계정 acquire 성공, placement 불변 |
| WS-07 권한 회수 | 편집자가 잠금을 가진 상태에서 owner가 view로 변경 → WS close **4403**, DB lock 제거, 기존 토큰 PUT 403. Scene 읽기는 유지. 검사 후 role을 edit로 복원 |
| 원시 DB | 사용자 2명, A 시안 wall/floor Placement 2개 각각 version 4, 잠금 잔여 0, integrity_check=ok, foreign_key_check 위반 0 |

새 서버 결함이나 계약 변경 필요 사항은 발견되지 않았다. B 제품 수정용 `fix/b-*` 브랜치는 만들지 않았다. 새 브랜치의 변경은 서버 검증 도구와 결과 문서·증거뿐이다.

## 검사 결과와 증거

| 검사 | 결과 |
|---|---|
| 새 실제 협업 서버 도구 | **13개 흐름 검사 PASS / HTTP 81건 / WS 수신 121건**. summary에 정확한 실행 SHA와 함께 기록 |
| 전체 backend `PYTHONPATH=backend …/backend/.venv/bin/pytest -q` | **134 passed, 2 xfailed, 5 warnings, 7.93s** |
| `python tools/check_contracts.py` | PASS: 47 API operation / 25 domain types / fixtures |
| A의 커밋된 3D 증거 재검사 | **26개 HTTP 요청·응답 계약**, grant 선행·토큰/CSRF boolean·로컬 파일 바이트 일치 PASS. A UI E2E를 Mac에서 중복 실행한 결과는 아님 |
| Node / npm | 기존 격리 24.22.3 / 11.19.1 재사용 |
| `npm ci` | PASS: 148 packages. 기존 optional fsevents install-script 경고 유지 |
| `npm run typecheck` | PASS: A의 2D/3D 테스트와 설정 포함 |
| `npm run build` | PASS: 2.32s. 기존 500kB 초과 chunk 경고 유지 |
| `npm test` | **14 passed**, skip 0 |

기존 xfail 2건은 finish/revoke invalid body 422 선언 공백이며 이번에도 그대로 남아 있다. WS 봉투 필수 키·UUID·시간대, 이벤트별 필수 payload, 구독 layout, token 전달 범위와 각 시나리오의 실제 결과를 검사했다. preview와 placement 전체 값은 frozen domain schema로 검사한다. Markdown WS 계약 전체를 기계적으로 완전 검증했다고 주장하지 않는다.

증거: [요약·13개 검사·최종 Scene](test-results/day8-ws-collaboration/summary.json), [계약 검증 HTTP 교환](test-results/day8-ws-collaboration/http-exchanges.json), [계정별 송수신 WS timeline](test-results/day8-ws-collaboration/ws-timeline.json), [migration](test-results/day8-ws-collaboration/migration.txt), [실제 서버 로그](test-results/day8-ws-collaboration/fastapi.txt).

재실행은 저장소 루트에서 backend 의존성이 설치된 Python으로 수행한다. 원본 Mac 환경 기준:

```sh
/Users/ialim/Desktop/3_2/CloudComputing/MARU/MARU_project/backend/.venv/bin/python \
  backend/tools/run_live_ws_collaboration.py \
  --artifacts /private/tmp/maru-ws-recheck
```

도구는 매 실행 별도 임시 DB·포트를 사용하고 완료 시 서버를 종료한다. 실제 TTL 대기로 약 20초 이상 걸린다. 브라우저·Node·AWS 설정은 이 서버 전용 도구에 필요하지 않다.

## A에게 전달할 다음 작업과 미완료

1. 최종 `feature/b-day8-integration` HEAD를 기준으로 React 두 context/계정의 2D↔3D 협업을 검증하고 실제 checkout SHA를 기록한다. 앱과 계약은 기존 A 3D 검증 기준과 같다. A의 `2856c9c` 및 B의 `6920c48`은 이미 포함되므로 개별 재병합하지 않는다.
2. UI에서 상대 잠금 표시·조작 차단·preview 표시와 commit 확정, 잠금 해제 후 재선택, 버전 충돌 시 draft 폐기·Scene 재조회, disconnect 시 토큰 폐기·재접속 후 재동기화를 확인한다. 서버 도구가 클라이언트 재연결을 명시적으로 수행한 결과와 React의 자동 백오프 구현 검증을 구분한다.
3. 이번 연결 종료는 정상 WS close를 사용했다. 실제 네트워크 단절/패킷 손실·외부 두 기기·프록시·GPU/성능 및 React 자동 재연결 시간 검증은 남아 있다. 공개 전환·세션 철회의 실제 다중 UI 조합도 이번 서버 시나리오에 포함하지 않았다. 기존 단위 회귀가 전체 실기기 검증을 대신하지 않는다.
4. A가 파일 바이트/렌더링을 포함하면 기존 로컬 저장소 대역을 사용했다는 사실을 유지하고 실제 S3 서명·IAM·만료·CORS 성공과 구별한다. 이번에 AWS 리소스를 생성하거나 배포하지 않았다.

원본 B worktree의 branch·HEAD·status·diff, 미커밋/미추적 파일 17개 해시 및 `develop/main` refs가 기존 보존 기록과 같음을 확인했다. 기존 작업을 stash/reset/정리하지 않았고 A 제품 코드·공통 계약·fixture는 수정하지 않았다. 사용자가 지금 콘솔에서 수행할 AWS 작업은 없다. A에게 최종 통합 SHA와 이 문서를 전달한 뒤 UI 협업 결과를 기다리면 된다.
