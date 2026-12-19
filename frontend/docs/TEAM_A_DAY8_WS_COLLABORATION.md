# Day 8 · 실제 두 사용자 React WebSocket 협업 검증

작성일: 2026-11-21 (Asia/Seoul)

**서로 다른 두 계정·두 브라우저 context의 실제 React 2D 화면과 FastAPI·native WebSocket·SQLite로 협업 검사 3개가 통과했다. 초대 링크, 시안 구독, 잠금 경쟁, 미저장 preview, 저장 방송, 편집권 인계, 자동 재접속·DB 재동기화와 실제 stale UI PUT 409 복구를 확인했다. HTTP/WS mock·fixture transport·프레임 보류/변조를 사용하지 않았다.**

**실제 서로 다른 기기 2대는 검증하지 않았다.** 같은 Windows PC의 설치된 Edge headless에서 격리된 BrowserContext 두 개를 사용했다. 이번 협업 UI 조합은 **2D↔2D**이며, 앞서 완료한 3D 단독 실서버 검증과 구분한다. HTTP/WS localhost 검사이므로 외부 두 기기 HTTPS/WSS AT-20 완료를 뜻하지 않는다.

## 1. 시작·최종 기준과 실제 실행 SHA

| 항목 | SHA / 브랜치 |
|---|---|
| 시작 시 최신 B 통합본 | `feature/b-day8-integration` @ `7cd6819bd1e676ba9a55187c6a09afdd83c40835` |
| 최종 B 통합 기준 | `feature/b-day8-integration` @ **`4cd66ca6587d5dd466008c9c3c64915c59ff5005`** |
| 초대 라우팅 수정 | `fix/a-day8-invite-route` @ **`041a79d`**, 원격 푸시 |
| 협업 검사 코드 | `fix/a-day8-ws-collaboration` @ `6735112e2ca593b12193726511b8fa0cc3f04b88` |
| **최종 실제 실행 checkout** | **`38ad36bf3e1602289ab5b704d026d102679f05b6`**, 초대 수정·협업 검사·최신 B 기준을 포함한 일반 merge |
| 프론트 제품 tree | `e8a79cacb52aca81dd9dc2061986eb26c7a1988b` |
| 백엔드 앱 tree | `25341549446aed777de001080f543f93b6f20bd5` |

React와 FastAPI를 같은 격리 worktree의 checkout `38ad36b`에서 실행했다. 백엔드 원본은 B 기준 `4cd66ca`와 동일하고 미커밋 제품 변경 없이 검사했다. 각 JSON의 `source`에 실행 checkout·B reference·제품 tree와 `sourceChanges: ""`를 기록했다. 뒤의 결과 문서/증거 커밋은 실행 SHA와 구분한다.

작업 중 B가 A의 3D 결과와 서버 다중 사용자 검증 도구를 `4cd66ca`에 통합하여 이 기준으로 갱신했다. B 원격 내용을 그대로 일반 merge했고, `.gitignore`·package scripts·tsconfig 충돌은 기존 2D/3D와 새 협업 항목을 모두 유지해 해결했다. Day 10 추가 제품 기능은 가져오지 않았다. 원래 작업 폴더의 브랜치·README 미커밋 수정·기존 문서 삭제는 그대로 보존했다.

## 2. 실제 연결과 초기 데이터

- Vite `http://127.0.0.1:4210` → Uvicorn `http://127.0.0.1:4211`, workers=1. `MARU_API_PROXY_TARGET`으로 실제 `/api` 및 `/ws` Upgrade를 전달한다.
- 변경하지 않은 B `app.main:app`, 실제 인증·세션·CSRF·권한·DB 잠금·Placement version 검사, Alembic으로 생성한 임시 SQLite를 사용한다. `reuseExistingServer: false`로 다른 개발 서버를 잘못 재사용하지 않는다.
- 새 계정 두 개를 실제 가입/로그인 API로 생성한다. A가 React 관리 화면에서 edit 초대 링크를 만들고 B가 **그 링크를 그대로 열어 실제 UI에서 수락**한다. 두 사용자 ID가 다르고, 양쪽 실제 WS hello·layout.subscribe·참여자 2명 표시를 확인한다.
- 저장소 대역을 전혀 실행하지 않는다. 테스트용 ready Asset 메타데이터 한 행만 임시 DB에 준비한 뒤, 실제 Artwork API로 작품을 등록한다. 작품 선택과 모든 Placement mutation은 실제 UI/API로 수행한다. 이미지·GLB 바이트 다운로드·S3는 이번 검사 범위가 아니다.
- `serve-ws-backend.py --read-state`는 임시 DB manifest와 경로를 검사한 뒤 같은 DB를 별도 연결로 읽는다. 실제 ORM 원시 열 `x_m/z_m/version`과 DTO·HTTP Scene을 독립 대조한다. 잠금은 소유 userId만 기록하고 token hash는 읽어 내보내지 않는다.

## 3. 요청한 항목별 결과

| 요청 | 실제 결과 |
|---|---|
| 1. 실행 기준 기록 | 시작 B `7cd6819`, 최종 B `4cd66ca`, 실제 실행 `38ad36b` 및 제품 tree를 증거에 기록 |
| 2. 실제 React/FastAPI | 실제 Vite·FastAPI·SQLite·native WS. HTTP/WS routing·mock·fixture transport·서버 auth override 없음 |
| 3. 두 계정·초대 | 실제 두 계정 → A UI 초대 생성 → B 링크 방문·수락 200 → 동일 private 전시 edit 참여 |
| 4. 연결·시안 구독 | 두 context의 실제 `system.hello(v3.0)` 및 `layout.subscribe` 송신, 동일 layoutId와 참여자 2명 UI 확인. 이후 상대 preview/commit 수신으로 실제 서버 구독도 확인 |
| 5. 동시 편집 차단 | A grant·DB 소유자 A 확인 → B 잠금 아이콘·실제 `lock.denied/LOCK_HELD`, inspector 없음·B PUT 0건 |
| 6. preview·commit | A x=5로 미저장 변경 → B 실제 Konva scene graph에 x=5 preview 색/opacity 표시, DB는 x=3/version1 그대로. 저장 후 B normal 표시와 DB x=5/version2 일치 |
| 7. 잠금 해제·인계 | A 저장 후 release → B 정상 grant, DB 소유자 B 확인 → B x=7 저장/version3 → A normal 표시·양쪽 Scene·원시 DB 일치 |
| 8. 종료·재접속 | B의 x=6.5 초안을 둔 채 실제 native WS close·브라우저 offline → 초안/편집 중단·DB 잠금 반환. A가 DB x=7로 갱신 → B online 후 자동 새 hello, GET scene+placements, subscribe 순서 → 최신 x=7 표시. 자동 PUT 없이 새 grant로 x=8/version3 명시적 저장 성공 |
| 9. stale version·실패 안전성 | 실제 동시 PUT으로 DB version2가 된 뒤 기존 version1을 가진 React form이 실제 409를 받음 → 초안 취소·양쪽 서버 x=4.5 표시·DB 불변. 새 grant/version2로 x=4.75/version3 저장 성공. B 잠금 거절 때도 잘못된 PUT 없음 |

preview 확인은 메시지 수신 여부만으로 판정하지 않았다. 실제 실행 중인 `window.Konva.stages`의 작품 Group 위치와 Rect fill/opacity를 **읽기만** 하고 화면 캡처를 함께 남겼다. preview의 `#8dbcc9/.6`과 commit의 `#c89d7c/1`이 실제 상대 화면에서 바뀌는지 검사했다. DOM·canvas·서버 응답·Query cache를 테스트 값으로 대체하지 않았다.

### 연결 종료·오프라인의 정확한 범위

테스트는 네이티브 WebSocket 객체 참조만 보관하고 `close(1000)`를 호출했다. send/receive/onmessage는 원래 native 구현 그대로다. BrowserContext의 실제 offline 설정으로 HTTP 재연결을 막았다가 online으로 복구했다. WS 메시지를 만들어 넣거나 가로채지 않았고, React 클라이언트의 실제 백오프·새 연결·전체 GET 동기화를 사용했다. 재접속한 연결의 hello 뒤와 subscribe 앞에 scene·placements GET이 모두 관찰되는지 검사했다.

이는 실제 기기의 Wi-Fi/케이블 단절·패킷 손실·네트워크 이동을 재현한 것은 아니다. B의 서버 도구가 재연결을 직접 수행한 검사와도 다르며, 이번에는 React 자동 재접속이 실행됐다.

### transport 가로채기 없이 만든 실제 버전 충돌

테스트 전용 브라우저 JS 작업에서 **동기 native XMLHttpRequest로 실제 선행 PUT**을 보내 DB version을 올리고, 같은 JS 작업이 끝나기 전에 **실제 React form의 requestSubmit**을 호출했다. 이로써 queued WS handler가 처리되기 전 UI가 기존 version으로 실제 저장하게 했다. WS 전달을 지연/변조하거나 HTTP 409를 주입하지 않았다. 서버가 실제 version을 검사해 409를 반환했고 UI가 초안을 버렸다.

이 동기 XHR은 테스트의 실제 경합 재현에만 있으며 제품 코드에 추가하지 않았다. 정상 편집 흐름은 실제 UI 버튼·입력·저장 동작으로 검사했다. 잘못된 version이나 토큰을 UI 요청에 강제로 끼워 넣지 않았다.

## 4. 발견한 프론트 오류와 기능별 수정

**초대 경로 오류 1건:** B는 `/invitations/accept?token=…`을 반환하지만 기존 React는 `/invite/:token`만 처리해 실제 링크를 열면 홈으로 이동했다. 수정 전 실제 서버 회귀가 수락 heading 누락으로 실패하는 것을 재현했다.

`fix/a-day8-invite-route`의 `041a79d`에서 다음만 수정했다.

- App에 서버가 반환하는 초대 경로를 추가하고 기존 별칭을 유지.
- query token 또는 기존 path token을 읽고, 토큰 없는 링크의 수락 차단·안내.
- 링크가 바뀌면 초대 화면 상태가 새로 시작하도록 route key 설정.
- 실제 서버의 정상 수락·재사용 거절·토큰 누락 회귀 추가.
- 기존 인증 E2E가 전시 관리로 라우팅 완료 전에 홈의 두 생성 버튼을 찾던 대기 누락도 수정. 목적 URL과 heading을 기다리며 임의 첫 버튼 선택이나 assertion 완화로 피하지 않음.

이 수정은 별도 기능 브랜치로 푸시했고 협업 브랜치에도 일반 merge했다. 협업 브랜치 전체를 통합할 때 같은 초대 커밋을 다시 cherry-pick할 필요가 없다. WebSocket client·editor·backend·공유 계약·fixture·생성 타입은 수정하지 않았다. **B 담당 서버 오류나 계약 변경 요청은 발견되지 않았다.**

## 5. 최종 실행 결과

환경: Windows, Node24.22.3/npm11.19.1, Python3.12.10, 설치된 Edge headless, 동일 PC의 BrowserContext 2개. 기존 Python 환경과 lockfile 버전 유지.

| 명령 | 결과 |
|---|---|
| `npm ci` | PASS, 148개 설치 |
| `npm run typecheck` | PASS, 2D·3D·협업 검사와 설정 포함 |
| `npm run build` | PASS, 3.66초. 기존 500kB 초과 chunk 경고 유지 |
| `npm test` | **14 passed**, 기존 단위 회귀이며 실서버 협업 판정과 구분 |
| `npm run test:e2e:ws:server` | **3 passed, 32.0초**, 전체 실제 두 사용자 React 협업 검사 |
| `npm run test:e2e:auth` | **3 passed, 14.4초**, 실제 가입·로그인·초대 회귀 |
| `python scripts/check-ws-server-evidence.py` | **16 실제 HTTP 교환 / 120 native WS 프레임 / 10 token 확인 쓰기 / 12 원시 DB 행 대조**, 3 시나리오 PASS |
| backend `pytest -q -p no:cacheprovider` | **134 passed, 2 xfailed, 5 warnings, 21.38초**. 기존 finish/revoke 422 계약 공백 유지 |
| `python tools/check_contracts.py` | **47 operation / 25 domain types / fixtures PASS** |

HTTP 요청/응답은 frozen REST/domain schema로 검사한다. WS는 실제 hello·구독·토큰 전달 범위, preview draft/commit Placement의 domain schema와 실제 UI/DB 결과를 확인했다. Markdown WS 계약의 모든 조합을 완전 기계 검증했다는 뜻은 아니다. 프레임·HTTP 건수는 해당 실행에서 관찰한 값이며 성능·지연 지표가 아니다.

## 6. 파일과 검토 증거

제품 수정: `frontend/src/App.tsx`, `frontend/src/pages/HomePage.tsx`. 회귀: `frontend/tests/v3/auth-browser/invite-server.spec.ts`, 기존 `auth-server.spec.ts`의 라우팅 대기.

협업 추가: `playwright.ws-server.config.ts`, `tests/v3/serve-ws-backend.py`, `tests/v3/ws-server-browser/helpers.ts`, `tests/v3/ws-server-browser/collaboration.spec.ts`, `scripts/check-ws-server-evidence.py`, package script·tsconfig·gitignore. README·이 보고서와 공개용 증거도 추가했다.

- [B의 실제 preview·잠금 거절 표시](test-results/day8-ws/b-receives-preview.png)
- [A에 반영된 B의 저장 결과](test-results/day8-ws/a-receives-b-commit.png)
- [B 재접속 후 최신 좌표](test-results/day8-ws/b-reconnected-latest.png)
- [실제 충돌 후 복구된 UI](test-results/day8-ws/real-ui-conflict-recovered.png)
- 요청·응답·WS 송수신·원시 DB·렌더러 관찰: [인계](test-results/day8-ws/handoff-evidence.json), [재접속](test-results/day8-ws/reconnect-evidence.json), [버전 충돌](test-results/day8-ws/version-conflict-evidence.json)

공개 증거는 토큰·쿠키·초대 query를 저장하지 않고 grant/release의 token은 `tokenPresent` boolean으로 기록한다. 실제 헤더와 grant 값의 일치 여부만 확인해 보존한다. 실패 trace·원본 로그·임시 DB manifest는 ignore된 경로에 두며 커밋하지 않는다.

## 7. 재실행·B 전달과 종료

```powershell
cd frontend
$env:PYTHON=(Resolve-Path ../.venv/Scripts/python.exe).Path
npm ci
npm run typecheck
npm run build
npm test
npm run test:e2e:auth
npm run test:e2e:ws:server
& $env:PYTHON -B scripts/check-ws-server-evidence.py --export
```

worktree에서는 B 의존성이 설치된 Python의 절대 경로를 지정한다. 협업 검사는 4210/4211, auth는 4180/4181 포트를 사용한다. 임시 DB만 쓰고 AWS와 사용자 DB는 사용하지 않는다. 기본 Edge이며 `MARU_BROWSER_CHANNEL=chrome`으로 설치된 Chrome을 선택할 수 있다. 결과는 `day8-ws-report/`, `day8-ws-artifacts/`에 생성된다.

B는 [서버 측 다중 사용자 결과](../../docs/DAY8_WS_COLLABORATION_RESULTS.md)와 이번 실제 React 결과를 함께 검토할 수 있다. **추가 서버 수정 요청은 없고, A의 초대 라우팅 수정과 협업 검증 브랜치를 통합 검토하면 된다.** backend/infra/contracts/fixtures는 최종 B 기준과 동일하다. 기존 xfail 2건은 합의 없이 변경하지 않았다.

요청한 로컬 두 context 협업 검증은 여기서 종료한다. 실제 다른 기기 2대·HTTPS/WSS·프록시·GPU 성능, 2D↔3D 다중 UI 조합, 실제 기기 네트워크 손실·세션 철회/공개 전환·장시간 TTL 조합은 별도이며 이번 결과로 통과 처리하지 않는다.
