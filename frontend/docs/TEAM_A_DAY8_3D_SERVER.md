# Day 8 · A React 3D 프론트엔드 실제 FastAPI 연동 검증

작성일: 2026-11-21 (Asia/Seoul)

**실제 React/R3F 화면과 수정하지 않은 B FastAPI·SQLite·WS를 연결한 4개 시나리오가 통과했다. 이미지·GLB 바이트 로딩, raycast 배치·속성 수정·저장·조회·새로고침·2D 좌표 일치·A/B 독립성과 준비 전 클릭·잠금 거절·버전 충돌 UI 복구를 확인했다. 제품 코드 오류는 발견하지 않아 검증 코드만 추가했다.**

파일 저장소는 AWS 대신 **loopback S3 전송 대역**을 사용했다. 따라서 이 결과는 실제 S3의 IAM·서명·만료·운영 CORS 검증이나 외부 두 기기 협업 완료를 뜻하지 않는다. API/WS 성공 응답을 fixture로 대체하지 않았다.

## 1. 최신 기준과 실제 실행 SHA

| 구분 | 기록 |
|---|---|
| 최종 B 통합 기준 | `origin/feature/b-day8-integration` @ `7cd6819bd1e676ba9a55187c6a09afdd83c40835` |
| A 기능 브랜치 | `fix/a-day8-3d-server` |
| 3D 검사 코드 커밋 | `b83b00d` — `test(frontend): verify real 3D placement and conflict UI workflows` |
| **최종 실제 실행 checkout SHA** | **`a65e2dd629e7df6f7e07fdfa46416e0897527842`**, A 검사 코드와 위 B 기준의 일반 merge |
| 프론트 제품 소스 tree | `2bf0a854ae5b3d90a684b9b514fdcb60b7375f2d` |
| 백엔드 앱 소스 tree | `25341549446aed777de001080f543f93b6f20bd5` |

프론트와 백엔드는 같은 격리 worktree의 checkout `a65e2dd`에서 실행했다. 백엔드 원본 기준은 B의 `7cd6819`이며, 앱과 전체 `backend/**`는 그 기준과 동일하다. 프론트 제품 소스도 B 기준과 동일하다. 각 JSON 증거의 `source`에 실제 checkout SHA·브랜치·B reference·제품 tree·제품 미커밋 변경 없음(`sourceChanges: ""`)을 넣었다. 뒤의 문서/증거 커밋은 실행 이후의 기록이며 실행 SHA로 대체하지 않는다.

처음에는 당시 최신 `83a3e8d`에서 분기했다. 검사 중 B가 `7cd6819`를 푸시한 것을 확인해 최신 통합본으로 일반 merge했다. B가 이미 포함한 A의 2D 검사·3D readiness 수정과 B API 검증 도구를 다시 개별 cherry-pick하지 않았다. package scripts와 tsconfig의 2D/3D 추가 항목 충돌만 양쪽 항목 유지로 해결했다. 최종 기준에서 설치·타입·빌드·단위·실제 3D·백엔드 pytest 게이트를 다시 실행했다.

Day 10 추가 제품 기능은 가져오지 않았다. 기존 다른 worktree와 사용자 README 수정·문서 삭제는 그대로 유지했다. 최종 B 기준 대비 `backend/**`, `infra/**`, `contracts/**`, `fixtures/**`, 생성 타입, `frontend/src/**`에 A가 수정한 파일은 없다.

## 2. 서버·파일 준비 방식

- Vite `http://127.0.0.1:4190` → 실제 Uvicorn `http://127.0.0.1:4191`, workers=1. Vite의 `MARU_API_PROXY_TARGET`으로 `/api`와 `/ws`를 같은 origin에서 프록시한다. 기존 auth/2D의 4180/4181과 구분했다.
- `serve-3d-backend.py`는 Alembic으로 매 실행 별도의 임시 SQLite DB를 생성하고 B의 `app.main:app`을 그대로 실행한다. 실제 가입·로그인·세션 쿠키·CSRF·권한·잠금·버전·공간 검증을 사용했다.
- 원본 `fixtures/artwork_sample.png`와 `fixtures/sculpture_sample.glb`를 React 업로드 UI로 전송했다. 실제 B 업로드 ticket → 파일 PUT → complete의 MIME·용량·PNG signature/GLB 구조 검증 → Artwork 등록을 수행했다. 2D 검사 때처럼 ready Asset 행을 직접 넣지 않았다.
- boto3의 `AWS_ENDPOINT_URL_S3`만 loopback 테스트 저장소로 지정했다. 테스트 키 값은 매 실행 무작위 생성한 임시 값이며 실제 AWS 키·버킷·리소스를 쓰지 않는다. 파일 객체는 메모리에만 존재한다. 저장소는 PUT/HEAD/GET/Range/CORS와 **실제 파일 바이트**를 전달하지만 AWS IAM·서명을 검사하지 않는다.
- R3F가 실제 B의 read-url API를 거쳐 읽은 PNG·GLB 응답 바이트의 SHA-256이 원본 파일과 일치하는지 확인했다. 실제 텍스처·GLB가 보이는 화면도 확인했다. 파일 로드 실패/URL 조회 실패 안내는 없었다. 대체 박스만 보이는 상태를 실제 파일 렌더링 성공으로 판정하지 않았다.

## 3. 요청한 1–8번의 검증 결과

| 요청 | 실제 검사 및 결과 |
|---|---|
| 1. 최신 기준·SHA | 위 표와 각 증거의 source에 B 기준 `7cd6819`, 실제 실행 `a65e2dd` 기록 |
| 2. 실제 React 3D 진입 | 실제 로그인 세션으로 `/exhibitions/{id}/3d` 진입, 실제 WS hello·동기화 후 Canvas 표시 |
| 3. 이미지·GLB 배치·수정 | 이미지의 벽 raycast와 GLB의 바닥 클릭으로 신규 배치. 이미지의 중심 높이·폭·회전, GLB의 x/z·폭·높이·깊이·회전을 inspector에서 수정하여 실제 PUT 저장 |
| 4. grant 후 배치·저장 헤더 | UI PUT **11건**(의도한 stale 409 포함) 모두 실제 grant 수신이 PUT보다 먼저이며 token 일치·CSRF 존재 확인. 신규 expectedVersion=0, 기존 현재 version 사용 |
| 5. Scene/Placement·3D UI | 실제 GET scene·GET placements와 저장한 Placement를 비교. UI inspector의 모든 수치 입력이 서버 값의 문자열과 정확히 일치 |
| 6. 새로고침·2D 일치 | 3D 새로고침 후 이미지·GLB 좌표/크기/회전 유지. 2D로 전환해 같은 필드 값 확인 |
| 7. A/B 독립성 | A 복제 직후 B의 배치 내용 동일 확인 → B 이미지 offset와 GLB x/z 수정 → A의 placement 전체 객체 불변. B 새로고침 뒤 B의 수정 값 유지 |
| 8. 준비 전·잠금 거절·충돌 | 아래 세 예외 시나리오에서 무단/자동 저장 없이 상태 복구 확인 |

정상 흐름의 저장 값 예:

- A 이미지: raycast offset 약 3.25m, 중심 높이 1.85m, 폭 1.25m, 높이 0.7m, 깊이 0.03m, 회전 15°, placement version 2.
- A GLB: x=4m, z=3.5m, 폭=1.1m, 높이=1.8m, 깊이=0.9m, 회전=40°, version 2.
- B 복제 후: 이미지 offset=5m, GLB x=6m/z=4m로 각각 수정·저장. A는 위 값을 유지.

실제 마우스 입력의 raycast 목표 근접 검사는 픽셀 오차를 허용하지만 **저장 후 동일성은 허용 오차 없이** 검사했다. API JSON의 부동소수 값을 임의 반올림하거나 별도 3D 좌표 모델로 저장하지 않았다.

## 4. 예외 흐름을 실제 서버로 재현한 방법

### 준비 전 클릭

실제 B 서버가 생성한 `lock.granted` 한 프레임의 **전달만** 잠시 보류했다. UI의 작품 버튼은 busy/disabled, inspector는 없으며, 이때 바닥을 클릭해도 PUT 0건·DB 배치 0건이었다. 원래 프레임을 전달하면 새 draft는 기본 x=6m/z=4m로 생성됐다. 준비 전 클릭을 나중에 재생하지 않았다. 그 뒤 새 클릭과 저장은 정상 수행됐다.

### 잠금 거절

실제 다른 계정을 가입·로그인시키고 edit 초대 수락 후 두 번째 브라우저 context에서 같은 작품 잠금을 보유하게 했다. 첫 번째 3D UI의 선택은 실제 `lock.denied/LOCK_HELD`로 거절됐다. inspector가 생성되지 않고 클릭·저장 요청도 발생하지 않았다. 다른 편집자가 취소해 잠금을 해제한 뒤 재선택·배치·저장이 성공했다. 두 계정의 이 잠금 검사만 수행했으며 전체 협업 동기화 게이트를 통과했다고 주장하지 않는다.

### 버전 충돌

version 1 배치를 UI에서 수정 중인 상태에서, 같은 유효 lease를 가진 실제 선행 REST PUT으로 DB를 version 2(x=4.5m/z=3.5m)로 갱신했다. 이때 실제 `placement.committed` 통지 전달만 지연해 UI가 이전 version을 보유하도록 했다. UI가 expectedVersion=1로 저장하자 실제 B 서버가 **409 `VERSION_CONFLICT`**를 반환했다. UI는 로컬 초안을 취소하고 GET scene/placements로 version 2를 재조회했다. 이후 새 grant로 재선택한 값이 서버 값과 일치했고 expectedVersion=2로 저장하여 version 3(x=4.75m)이 됐다. 새로고침 후에도 일치했다. 자동으로 이전 초안을 재저장하지 않았다.

정상/잠금 거절 시나리오는 HTTP/WS 응답 가로채기를 쓰지 않았다. 준비 전·충돌 2건에만 Playwright `routeWebSocket().connectToServer()`로 **실제 B 연결을 유지하며 지정 프레임의 배송 시점만 조절**했다. 클라이언트 메시지는 실제 B 서버로 전달하고 나머지 서버 프레임도 그대로 전달했다. grant·commit·409·REST 본문을 생성하거나 수정하지 않았고 인증 dependency override도 없다. 이 fault injection과 파일 저장소 전송 대역을 독립적인 테스트 조건으로 기록한다.

## 5. 최종 실행 결과

Windows, Node24.22.3/npm11.19.1, Python3.12.10, 설치된 Edge headless/software WebGL. 기존 Python 환경과 lockfile의 버전을 유지했다.

| 검사 | 실제 결과 |
|---|---|
| `npm ci` | PASS, 148개 설치 |
| `npm run typecheck` | PASS, 2D/3D 검사 코드·설정 포함 |
| `npm run build` | PASS, 3.68초, 기존 500kB 초과 chunk 경고 유지 |
| `npm test` | **14 passed**, 기존 단위 회귀 |
| `npm run test:e2e:3d:server` | **4 passed, 32.9초**, 실제 3D 프론트·FastAPI·SQLite·WS |
| `python scripts/check-3d-server-evidence.py` | **26개 실제 HTTP 교환 / 4개 시나리오**, 원본 계약·grant 선행·token/CSRF boolean·로컬 파일 바이트 검사 PASS |
| backend `pytest -q -p no:cacheprovider` | **134 passed, 2 xfailed, 5 warnings, 13.95초**. 기존 finish/revoke 422 계약 공백 유지 |
| `python tools/check_contracts.py` | **47 operations / 25 domain types / fixtures PASS** |

제품 오류·추가 계약 공백·B 수정 요청은 발견되지 않았다. 최초 관찰기 구현이 Vite HMR WS까지 기록하여 payload 없는 메시지에서 실패한 것은 테스트 관찰기 오류였다. 전시 WS 경로만 관찰하도록 고쳤고 제품 코드를 수정하지 않았다. 기존 fixture 3D E2E 10개 통과 이력과 이번 실서버 UI 4개 결과는 서로 다른 검증이다.

## 6. 변경 파일과 증거

새 코드: `playwright.3d-server.config.ts`, `tests/v3/serve-3d-backend.py`, `tests/v3/local-3d-object-store.py`, `tests/v3/3d-server-browser/helpers.ts`, `tests/v3/3d-server-browser/editor.spec.ts`, `scripts/check-3d-server-evidence.py`, `scripts/export-3d-server-evidence.py`. 설정: `package.json`의 `test:e2e:3d:server`, `tsconfig.json`의 새 검사 포함, `.gitignore`의 임시 산출물 제외. 문서: README의 안내와 이 보고서·검토용 증거.

화면:

- [실제 이미지·GLB와 A의 3D 좌표](test-results/day8-3d/3d-real-image-glb.png)
- [동일 Placement의 2D 좌표](test-results/day8-3d/2d-same-placement.png)
- [독립된 B 시안](test-results/day8-3d/3d-independent-b.png)
- [충돌 복구 후 새 버전](test-results/day8-3d/3d-conflict-recovered.png)

요청·응답과 boolean 증거: [정상 왕복](test-results/day8-3d/roundtrip-evidence.json), [준비 전 클릭](test-results/day8-3d/readiness-evidence.json), [실제 잠금 거절](test-results/day8-3d/denial-evidence.json), [실제 버전 충돌](test-results/day8-3d/conflict-evidence.json).

공개용 증거에는 `lockToken`, CSRF, 세션 쿠키, 초대 토큰, presigned URL을 저장하지 않았다. 내보내기 스크립트가 **원본 응답을 먼저 계약으로 검사한 뒤**, 공개용 사본에서 optional `assetUrl`/`posterUrl` 필드만 제거하며 각 사본의 `redactions`에 이를 명시한다. 좌표·버전·오류 응답은 바꾸지 않는다. 서명 URL이 포함된 원본 JSON, 실패 trace와 실행 로그는 ignore된 경로에만 두고 커밋하지 않는다. 26건은 선택한 Scene/Placement 교환이며 전체 47 operation의 브라우저 수용 범위를 뜻하지 않는다.

## 7. 재실행과 남은 범위

```powershell
cd frontend
$env:PYTHON=(Resolve-Path ../.venv/Scripts/python.exe).Path
npm ci
npm run typecheck
npm run build
npm test
npm run test:e2e:3d:server
& $env:PYTHON -B scripts/check-3d-server-evidence.py
& $env:PYTHON -B scripts/export-3d-server-evidence.py
```

worktree에서는 B 의존성이 설치된 Python의 절대 경로를 지정한다. 기본 Edge이며 `MARU_BROWSER_CHANNEL=chrome`으로 설치된 Chrome을 선택할 수 있다. 검사 포트는 4190/4191이며 실제 AWS 자격증명·사용자 DB를 쓰지 않는다. HTML 보고서·실패 산출물은 `frontend/docs/test-results/day8-3d-report/`, `day8-3d-artifacts/`에 생성된다.

B의 별도 [3D API 검증](../../docs/DAY8_3D_SERVER_VERIFICATION.md)과 이번 React 3D UI 검증을 함께 검토할 수 있다. **B에게 요청할 서버 수정 사항은 없다.** 실제 S3 서명/만료/권한, 외부 기기 GPU·성능, 두 사용자 전체 동기화·TTL·네트워크 단절/재연결·공개 전환/권한 회수의 종합 협업 검증은 남아 있다. 이번 결과로 Day 8 전체 P0 게이트를 완료 처리하지 않는다.
