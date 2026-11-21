# 팀원 A · Day 10 구현 및 공동 검증 인수인계

기준일: 2026-11-21 (Asia/Seoul)

브랜치: `feature/a-day10-integration`

기준: `MARU_MASTER_PLAN_v3.md` §13, REST·domain·WS 공통 계약.

Day 10까지 A가 담당하는 프론트 구현과 로컬 실서버 통합을 진행했다. **AWS 배포와 실제 외부 기기 2대의 수용 검증은 아직 완료되지 않았다.** 공통 계약·생성 타입·fixtures·backend·infra를 변경하지 않았다. 기존 사용자 변경인 루트 README 수정과 NODE24_MIGRATION.md 삭제는 보존한다.

## Day별 현재 범위

| 일정 | A의 구현·검증 범위 | 남은 공동 검증 |
|---|---|---|
| Day 1–2 | 기존 React 전환, 생성 타입·API client·라우팅·개발 프록시 유지 | 배포 origin에서 API 연결 |
| Day 3–4 | 실제 B 서버 인증, 전시·초대·권한·시안·2D 저장 흐름 | 실제 private S3 업로드·CORS |
| Day 5–6 | PNG/GLB 업로드·파일 검증·읽기·3D 표시, 동일 Placement 편집, 재조회·재로그인·A/B 독립성 | 실제 S3 서명·만료·재발급, 실제 GPU·기기 |
| Day 7–8 | 두 브라우저 계정의 실제 WS 잠금 경쟁·preview·commit·stale version·재연결·권한 회수 | 서로 다른 외부 기기 HTTPS/WSS |
| Day 9–10 | 공개 소개와 동의 안내, 오류·벽 참조 안내·수동 재연결·조회 전용 UI, 배포 확인 명령 준비 | B의 EC2/TLS 배포 후 공동 확인 |

## 수정한 제품 동작

- **실서버 초대 URL 수락:** B가 반환하는 `/invitations/accept?token=…`를 처리한다. 기존 `/invite/:token`도 유지한다. 토큰이 없는 링크는 수락을 막고 안내한다. REST 경로·요청 본문은 변경하지 않았다.
- **벽 참조 안내:** `WALL_HAS_PLACEMENTS`의 기존 `details.affectedLayouts`를 읽어 관련 시안 이름과 이동 링크를 표시한다. 거절된 공간 입력은 그대로 유지한다. 이동하면 해당 입력이 취소됨을 안내한다. 배치를 제거한 뒤 벽 수정이 가능하며 작품 원본은 유지된다.
- **권한 회수·공개 전환:** WS가 접근 변경 코드로 종료되면 초안·잠금을 버리고 계정·권한·scene을 재조회하며 편집 모달을 닫는다. 조회 전용 화면은 편집 WS를 열지 않고 scene을 10초마다 조회한다.
- **연결 복구:** 수동 재연결 버튼은 기존 연결·잠금·초안을 정리하고 새 `hello → GET scene/placements → subscribe`를 거친다. 연결을 중지할 때도 화면의 편집 가능 상태를 끈다. 서버가 해제한 잠금의 기존 만료 타이머도 정리한다.
- **공개 소개:** 홈의 공개 전시 카드에서 `/public/exhibitions/:id`로 이동한다. 소개는 공개 소개 API만 사용하며 private workspace·members·layouts·scene·편집 WS를 요청하지 않는다.
- **동의 안내:** 기록 항목, 동의 거부와 철회 안내, 기본 미선택 확인란을 제공한다. Day 13–14의 1인칭 관람·로그·철회 기능이 아직 없으므로 입장 버튼은 준비 중으로 표시한다. 확인란을 눌러도 동의를 제출하거나 visitToken을 발급하지 않는다. 관람 구현 시 서버의 현재 동의 버전과 실제 철회 절차를 연결해야 한다.

## 로컬 통합 검사 구조

`npm run test:e2e:integration`은 변경하지 않은 B 앱을 실제 Uvicorn으로 실행한다. 임시 DB에 Alembic migration을 모두 적용하며 실제 인증·CSRF·권한·DB 트랜잭션·WS·파일 검증을 사용한다. Playwright의 API/WS routing이나 인증 dependency override는 없다.

실제 AWS 대신 **테스트 전용 loopback S3 전송 대역**을 사용한다. boto3의 `AWS_ENDPOINT_URL_S3`에 임시 HTTP endpoint를 지정하고, 매 실행 임의 생성하는 테스트용 자격증명 값을 사용한다. PUT/HEAD/GET/Range/CORS와 파일 바이트를 전달하되 서명·IAM·실제 S3 정책은 검사하지 않는다. 객체는 메모리에만 존재한다. 운영 빌드는 이 코드를 import하지 않으며 실제 AWS 자격증명·DB·버킷을 사용하지 않는다.

검사 대상:

1. PNG·GLB 등록 → 2D 신규 저장 → 3D 수정 → 2D·새로고침·재로그인 재조회 → A/B 독립성.
2. 실제 초대 링크 수락 → 두 계정 잠금 경쟁 → preview가 DB를 변경하지 않음 → 저장 방송 → stale PUT 409 → 연결 종료 후 초안 폐기·서버 좌표 복구 → 편집 권한을 view로 낮췄을 때 편집 중단.
3. 빈 B 시안에서도 A의 외곽 벽 참조가 있으면 공간 수정 409 → 입력 보존·A 이동 링크 → 배치 제거 후 벽 저장 성공·작품 원본 보존.
4. 비회원 private 소개 404·비참여자 private scene 404, view 수정 403·UI 비활성화, 작품이 있는 최종안 공개·owner 편집 잠금, 비회원 공개 소개·동의 안내에서 scene/방문 세션/편집 WS 요청 없음.
5. MIME·확장자만 PNG인 잘못된 파일의 서버 signature 검사 422와 업로드 오류 표시.

실제 네트워크 단절 대신 테스트가 실제 브라우저 WebSocket을 닫아 재연결을 유발한다. 같은 PC의 브라우저 context 2개는 AT-20의 외부 물리 기기 2대를 대신하지 않는다.

## 재실행

2026-11-21 실제 실행 결과 (Windows, Node24.22.3/npm11.19.1, Python3.12.10, 설치된 Edge/headless/software WebGL):

| 명령 | 결과 |
|---|---|
| `npm ci` | PASS, lockfile 기준 148개 설치 |
| `npm run typecheck` | PASS, 제품 코드·추가 Playwright 설정·통합/배포 검사 타입 포함 |
| `npm run build` | PASS, 최종 43.52초. 브라우저 검사 병행 중 실행했으며 배포 성능 수치가 아님. 기존 500kB 초과 chunk 경고 유지 |
| `npm test` | **16 passed**, 중지/재시작 상태와 해제된 lease 타이머 회귀 포함 |
| `npm run test:e2e` | **10 passed**, 최종 1.1분. fixture transport 기반 |
| `npm run test:e2e:integration` | **5 passed, 36.4초**, 최종 단독 실행. 실제 B 앱·임시 DB·WS·loopback 저장소 대역 |
| `npm run test:e2e:auth` | **2 passed, 10.1초**, 실제 B 인증·CSRF 회귀 |
| backend `pytest -q -p no:cacheprovider` | **134 passed, 2 xfailed, 5 warnings, 13.51초**. 기존 finish/revoke 422 계약 공백 유지 |
| `tools/check_contracts.py` | **47 operation / 25 domain type / fixtures PASS** |
| `frontend/scripts/check-browser-contracts.py` | **135 REST 교환 / 3 fixture 시나리오 PASS**. 실제 서버 API 전체 수용 범위를 뜻하지 않음 |
| `npm run test:e2e:deployed -- --list` | 설정·1개 검사 발견 PASS. 예약된 `.invalid` origin으로 목록만 확인했고 외부 접속 없음. **배포 수용 검사는 미실행** |

WebGL fixture 검사·실서버 검사·빌드를 병행한 실행에서는 실서버의 잠금 거절 알림 확인이 5초를 초과해 1건 실패했다. 실패 snapshot에는 `LOCK_HELD`가 표시됐지만 제한 시간 내 assertion은 통과하지 못했다. 검사 의미·시간 제한을 완화하지 않았고, 최종 실서버 검사를 단독 실행해 5건 모두 통과했다. 이 환경에서는 GPU software renderer를 사용하는 브라우저 검사와 빌드를 순차 실행한다. 실제 기기 성능 검증은 여전히 필요하다.

화면 확인: [실제 서버 3D](test-results/day10/real-server-3d.png), [공개 소개·동의 안내](test-results/day10/public-consent.png). 토큰이 포함될 수 있는 trace와 전체 traffic은 커밋하지 않았다. 기존 자동 생성 fixture traffic 파일도 이번 제품 변경에 포함하지 않았다.

Node24와 B 의존성이 설치된 루트 `.venv`가 필요하다. Windows에서 B 의존성의 uvloop 설치 제한은 기존 인수인계 기록을 따른다. 백엔드 파일을 임의로 바꾸지 않는다.

```powershell
cd frontend
npm ci
npm run typecheck
npm run build
npm test
npm run test:e2e
npm run test:e2e:auth
npm run test:e2e:integration
```

`auth`와 `integration`은 각각 4180/4181 포트를 사용하므로 동시에 실행하지 않는다. 일반 fixture 검사는 4178 포트다. `PYTHON`으로 다른 Python 경로, `MARU_BROWSER_CHANNEL=chrome`으로 설치된 Chrome을 지정할 수 있다. 기본 브라우저는 Edge다. 통합 HTML 결과는 `frontend/docs/test-results/day10-report/`, 스크린샷·실패 trace는 `day10-artifacts/`에 생성되며 Git에 포함하지 않는다. 이 파일에는 임시 세션 정보가 들어갈 수 있으므로 공개하지 않는다.

## B 배포 후 A·B 공동 Day 10 수용 순서

배포 설정은 B의 `docs/AWS_RUNBOOK.md`를 따른다. A는 배포된 origin을 사용하며 IP·키를 제품 소스에 넣지 않는다. 두 사람이 B의 실제 HTTPS 주소와 테스트 계정·전시를 공유한 뒤 다음을 수행한다.

1. 외부 기기 2대에서 인증서 오류 없이 HTTPS를 연다. 각자 다른 계정으로 로그인한다.
2. owner가 edit 초대 링크를 만들고 다른 기기가 한 번 수락한다. private 전시의 비참여자 접근도 거절되는지 확인한다.
3. 실제 private S3에 PNG·GLB 업로드 후 complete·재열기·새로고침을 확인한다. 읽기 URL 만료·재발급 후 파일 표시도 확인한다.
4. 한 기기는 2D, 다른 기기는 같은 시안의 3D에서 동일 작품 잠금 경쟁을 확인한다. preview는 미저장이고 저장 뒤에만 DB 값이 바뀌는지 확인한다.
5. 2D↔3D 좌표 일치, A/B 독립성, 참조 벽 409·관련 시안 안내, 오래된 버전 PUT 거절을 확인한다.
6. 기기 네트워크를 끊어 초안 취소·저장 차단을 확인하고, 복구 후 서버 scene 재조회·잠금 재획득을 확인한다. 권한 회수·공개 전환 후에도 편집이 중단되어야 한다.
7. 로그아웃한 기기에서 공개 소개만 접근하고, 동의 안내를 열어도 scene·위치 기록이 생성되지 않는지 확인한다.
8. 날짜·브라우저·기기·HTTP 상태·WSS Upgrade·화면 캡처를 기록한다. 토큰·쿠키·서명 URL은 보고서에서 가린다.

다음 읽기 전용 smoke 명령도 준비했다. **실제 배포 주소가 없어 미실행**이며, 성공해도 위 인증·S3·WSS·두 기기 검사를 대신하지 않는다.

```powershell
$env:MARU_DEPLOYED_BASE_URL='https://B가-전달한-호스트'
npm run test:e2e:deployed
```

실제 인증서 검증을 끄지 않는다. 공개 전시가 없으면 소개 화면 검사 미실행을 테스트 annotation에 기록한다. 배포 검사 결과는 `deployed-report/`, `deployed-artifacts/`에 생성된다.

## 환경 복구 기록

이번 Windows 실행에서는 NVM shim이 제한 환경에서 `NVM4306`으로 npm 실행을 막아 허용된 확장 권한에서 실행했다. SQLAlchemy 2.1.9의 네이티브 DLL은 Windows application control에 의해 차단됐고 같은 wheel 재설치로도 해결되지 않았다. 버전·보안 정책을 바꾸지 않고 [SQLAlchemy 공식 순수 Python 설치 옵션](https://docs.sqlalchemy.org/en/21/intro.html#building-the-cython-extensions)으로 같은 2.1.9를 설치했다.

```powershell
$env:DISABLE_SQLALCHEMY_CEXT='1'
.\.venv\Scripts\python.exe -m pip install --force-reinstall --no-deps --no-binary SQLAlchemy SQLAlchemy==2.1.9
```

백엔드 pytest의 최초 제한 환경 실행은 임시 디렉터리 접근 거절 2건이 있었으며, 허용된 확장 권한에서 전체 재실행했다. 이 환경 조치로 requirements·서버 소스는 바꾸지 않았다.
