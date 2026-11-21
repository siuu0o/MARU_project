# Day 8: 실제 2D ↔ 3D 교차 협업 검증

검증일: 2026-11-21 KST. 작업자 A / `fix/a-day8-cross-editor`.

## 실행 기준과 재사용 범위

- 시작 시 fetch한 B 통합: `feature/b-day8-integration` / `d84757cea450028f7073b8f9d2290f57605ef772`. 완료 전 `git ls-remote`에서도 동일 SHA 확인.
- 최종 테스트의 프론트·백엔드 실행 checkout: `d4c0ed2013c8135989fafa08199c5d9464100e60`. 이 보고서·증거를 추가하는 후속 커밋은 실행 코드 변경 없음.
- 프론트 `src` tree: `c961d8ac4d62551dfc69343b9f67e9a4dc63f795`.
- 백엔드 `app` tree: `25341549446aed777de001080f543f93b6f20bd5`. B 통합과 백엔드 전체 동일. contracts, fixtures, 생성 타입 변경 없음.
- Day 10 브랜치의 코드는 가져오지 않았다. 원래 작업 디렉터리의 사용자 README 변경·문서 삭제도 건드리지 않았다.
- Windows / Node 24.22.3 / npm 11.19.1 / Python 3.12 / Playwright 기본 headless Edge, 서로 다른 BrowserContext와 계정 2개. 실제 다른 기기 간 검증은 하지 않았다.

기존 커버리지 조사:

| 기존 코드 | 기존 검증 | 이번 추가 |
|---|---|---|
| B Day 8 `test:e2e:ws:server` | 2D ↔ 2D 잠금·preview·commit·재접속·충돌 3개 | 동일 설정·서버·Probe·계정/초대 헬퍼 재사용, B의 화면만 3D로 선택 가능하게 함 |
| B Day 8 `test:e2e:3d:server` | 단일 3D 편집·오류 처리 | 기존 inspector 검증 함수 재사용 |
| 원래 작업 디렉터리의 Day 10 `test:e2e:integration` | 2D → 3D 전달 일부, 잠금·충돌·재접속 | Day 10 코드 미병합. 양방향 실제 렌더링과 전체 변환·DB·복구 검증이 추가로 필요 |

B Day 8에는 `test:e2e:integration` 명령이 없어서 기존 `playwright.ws-server.config.ts`에서 `--grep cross-editor`로 신규 테스트 하나만 선택하는 별칭을 추가했다. 서버/Playwright 설정은 새로 만들지 않았다. 인증·초대·업로드 전용 E2E는 재실행하지 않았다. 준비 단계의 계정·초대 처리는 기존 `team()` 그대로 사용했다.

## 실제 연동과 파일 준비

React(Vite :4210), 변경 없는 B FastAPI(Uvicorn :4211), 임시 SQLite, 실제 native WebSocket으로 실행했다. HTTP/WS interception, fixture transport, 가짜 수신 프레임을 사용하지 않았다. Socket 관찰 및 실제 close(1000), BrowserContext offline만 사용했다.

기존 WS 헬퍼가 임시 DB에 ready GLB Asset **메타데이터만** 준비하고, Artwork 등록과 Placement 저장은 실제 API로 수행한다. S3 bucket은 비어 있으며 실제 read-url API는 503을 반환한다. 파일 응답을 대체하지 않고 제품의 기존 fallback BoxGeometry를 실제 3D 렌더러에서 관찰했다. 따라서 이 결과는 **교차 협업과 배치 변환 검증**이며 GLB 바이트 로딩·업로드·S3 성공 검증이 아니다.

2D는 실제 Konva 노드의 위치·Rect 크기·회전·preview 색/투명도를 읽었다. 3D는 Vite에 이미 로드된 R3F `_roots`의 실제 Three Scene에서 작품 Group 위치·회전과 BoxGeometry 크기를 읽었다. 상태 주입이나 제품용 테스트 훅은 추가하지 않았다. 2D에 표현되지 않는 높이는 양쪽 실제 속성 폼과 Scene/SQLite에서 확인했다.

## 결과

| 범위 | 실제 확인 결과 |
|---|---|
| 잠금 경쟁 | 2D A의 lock.granted 후 3D B는 lock.denied / LOCK_HELD, 폼·PUT 없음. A 저장/해제 뒤 B 편집 성공 |
| 2D → 3D preview/commit | x=5, z=3.5, 폭=1.1, 높이=1.8, 깊이=0.9, 회전=40°의 실제 3D 변환 일치. preview 중 DB version 1 유지, commit 후 version 2 |
| 3D → 2D preview/commit | x=6, z=4, 폭=0.8, 높이=1.4, 깊이=0.6, 회전=70°. 실제 2D 위치·폭·깊이·회전·preview 스타일 일치. preview 중 DB version 2 유지, commit 후 version 3 |
| 토큰·버전 | PUT 6건 모두 실제 grant보다 뒤, grant의 잠금 토큰과 X-Edit-Lock 일치, CSRF 존재. expectedVersion: A 0/1/4, B 2/3/3 |
| 실제 버전 충돌 | B의 실제 동기 XHR가 expectedVersion=3으로 x=7,z=4.5를 저장하여 version 4 생성. 같은 브라우저 JS task에서 실제 React 폼 제출은 old expectedVersion=3 / x=7.5로 409 VERSION_CONFLICT. 로컬 초안 폐기, 양쪽 version 4 복원, DB 덮어쓰기 없음 |
| 재접속 | 3D B의 미저장 x=8.5 초안·잠금이 실제 연결 종료로 폐기됨. A가 오프라인 동안 version 5 저장. B 재접속 hello → 실제 Scene/placements GET → subscribe 순서 확인. B 자동 PUT 0건 |
| DB·새로고침 | 최종 x=8,z=5, 폭=1.2, 높이=2, 깊이=1, 회전=90°, version=5. raw SQLite 행·Scene Placement 전체 동일. 3D y=1, 양쪽 새로고침 후 동일 변환·속성 값 유지 |

토큰 값을 제거한 [실제 요청·응답/WS/렌더러/DB 증거](cross-editor-evidence.json), [3D preview 화면](cross-preview.png), [3D 복구 화면](cross-restored.png)을 포함한다. 초대·세션·잠금 토큰이 포함될 수 있는 원본 trace는 커밋하지 않았다.

## 발견한 A 오류와 최소 수정

첫 신규 실행에서 연속 속성 변경 후 상대 3D의 rotation이 40° 대신 0°로 남았다. 기존 `CollaborationClient.preview()`는 100ms 이내 변경을 버리고 마지막 값의 후속 전송이 없었다. [수정 전 화면](before-fix-3d-preview.png).

수정: artwork별 최신 preview를 모아 제한 시간이 끝나면 전송한다. release, lock.changed 해제, reset/disconnect 시 대기 타이머를 취소하고, 전송 직전 연결·잠금 만료를 재검사한다. 서버의 별도 100ms 수신 제한에 여유를 두어 125ms(최대 8Hz, 계약상 최대 10Hz 이하)로 전송한다. 기존 단위 테스트에 마지막 변경 전달과 release 뒤 대기 전송 취소 검증을 추가했다.

중간 100ms 후속 전송 구현에서도 역방향 회전이 70° 대신 40°로 남은 실행 1건이 있었다. 서버가 별도로 100ms 미만 도착 preview를 버리는 코드와 관련된 경계 타이밍 가능성을 고려해 위 여유를 적용했다. 당시 송수신 프레임을 별도 저장하지 않아 **B 결함으로 확정하지 않는다**. 이후 실패 시에는 정제된 프레임과 렌더러 상태도 저장하도록 테스트를 보강했다.

커밋 단위: `4b876f6` 검증 시나리오/재사용 → `5b11543` 마지막 preview 전달 수정 → `d4c0ed2` 전송 여유·큐 취소 회귀 및 실패 증거 보존 → 후속 보고서/증거 커밋.

변경 파일:

- `frontend/src/features/collaboration/client.ts`: 유일한 제품 코드 수정.
- `frontend/package.json`: integration 실행 별칭.
- `frontend/tests/v3/ws-server-browser/helpers.ts`: B 편집 화면 선택 매개변수, 기본 2D 동작 유지.
- `frontend/tests/v3/ws-server-browser/cross-editor.spec.ts`: 신규 시나리오 하나, 실제 렌더러 관찰.
- `frontend/tests/v3/core.test.mjs`: 기존 throttle 테스트에 마지막 전송·취소 검사 추가.
- `frontend/scripts/check-ws-server-evidence.py`: 기존 증거 검사기에 cross-editor 선택/내보내기 추가.
- `frontend/docs/test-results/day8-cross/*`: 이 보고서와 정제된 증거·화면.

## 실행 기록

| 명령 | 결과 |
|---|---|
| `npm ci` | exit 0. npm 로그 `2026-11-21T06_07_39_994Z-debug-0.log`의 title/exit/ok 확인 |
| `npm run test:e2e:integration` (최종 d4c0ed2) | 1 passed (1.3m), 테스트 자체 1.1m |
| `python -X utf8 scripts/check-ws-server-evidence.py --cross-editor --export` | 1 scenario / 실제 HTTP 15건 / native WS 116 frames / 토큰 검사 PUT 6건 / raw DB 9행 검사, 계약 JSONSchema 검증 통과 |
| `npm run test:e2e:ws:server -- --grep-invert cross-editor` | 최종 관련 회귀 1회, 3 passed (32.8s) |
| `python -X utf8 scripts/check-ws-server-evidence.py` (회귀 뒤) | 3 scenarios / 실제 HTTP 16건 / native WS 124 frames / 토큰 검사 PUT 10건 / raw DB 12행 검사, 계약 검증 통과 |
| `npm run typecheck` / `npm run build` | 최종 제품 코드에서 모두 exit 0. Vite의 기존 큰 chunk 경고만 존재 |
| `npm test` | 14 passed. 기존 단위 계층의 transport doubles는 실제 연동 성공 근거에 사용하지 않음 |
| 백엔드: `python -X utf8 -m pytest -q` | 134 passed, 2 xfailed, 5 warnings (15.44s). 먼저 기본 cp949 실행은 conftest 로딩 중 UnicodeDecodeError로 중단되어 UTF-8 모드로 실행. 서버 코드 수정 없음 |
| `git diff --check` | 통과 |

신규 테스트만 오류 수정 과정에서 4회 실행했다: 원본 실패(16.5s), 100ms trailing 역방향 실패(24.3s), 진단 보강 후 통과(1.5m), 최종 125ms 코드 통과(1.3m). 전체 E2E 반복 실행은 하지 않았다. 관련 기존 WS 회귀는 최종에 한 번 실행했다.

백엔드의 2 xfailed 및 경고는 기존 방문 종료/철회 계약 ADR-0001 등의 범위이며 이번 협업 오류가 아니다. 실패를 숨기거나 백엔드/공통 계약을 변경하지 않았다.

## B 전달 사항

이번 범위에서 B 수정이 필수인 확정 오류는 없다. B 통합 시 A의 preview 수정과 테스트/증거 커밋을 함께 가져오면 된다. 재현 명령은 위 `test:e2e:integration`이며 기존 PYTHON 환경변수로 가상환경 실행 파일을 지정한다. 100ms 경계에서의 중간 preview 누락은 위 관찰과 수신 throttle 위치(`backend/app/ws/hub.py`)를 참고하되, B 결함으로 확정하지 않는다.

실제 서로 다른 기기, GLB 파일 전달, Day 10 기능, AWS 작업은 수행하지 않았다. 이번 요청 범위에서 검증을 종료한다.
