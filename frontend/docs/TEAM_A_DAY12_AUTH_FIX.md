# Day 12 통합 · Auth 메뉴 회귀 수정

검증일: 2026-11-26 (Asia/Seoul). 수정 브랜치: `fix/a-day12-auth-navigation`.
기준: `origin/feature/b-day12-integration @ 9b62a80`. `docs/DAY12_AB_INTEGRATION.md`를 확인하고 최신 통합 HEAD에서 분기했다. 후속 개발도 최신 통합 브랜치를 먼저 받아 이를 기준으로 분기한다.

## 변경

`tests/v3/auth-browser/auth-server.spec.ts`의 공통 전시 생성 절차를 현재 UI에 맞췄다. 전시 선택 전에는 전시별 `◫ 전시 관리` 링크가 없음을 확인하고, 항상 제공되는 주 메뉴의 `▣ 내 전시` 링크로 `/mine`에 이동해 기존 생성 절차를 수행한다. 회원가입·로그인 두 테스트가 이 절차를 공유한다.

익명 CSRF 401, 선행 CSRF 조회/헤더 없는 가입·로그인, 보호된 요청의 CSRF 획득·전송, CSRF 누락/오류 403, 로그아웃 이후 익명 상태 검증은 유지했다. API/WS mock이나 인증 우회는 추가하지 않았다. 제품 코드·backend·contracts·fixtures·생성 타입은 수정하지 않았다. 기존 README 변경은 커밋 대상에서 제외한다.

## 실행 결과

Windows, Node 24.22.3 / npm 11.19.1, Edge headless, 실제 B FastAPI와 임시 SQLite.

| 명령 | 결과 |
| --- | --- |
| `npm ci` | 148 packages, 성공 |
| `npm run typecheck` | 성공 |
| `npm run build` | 성공, 기존 500 kB 초과 chunk 경고 유지 |
| `npm test` | 16 passed |
| `npm run test:e2e:auth` | 3 passed, 15.2초 (수정한 인증 2개 + 기존 초대 1개) |
| `npm run test:e2e:cross-editor` | 1 passed, 31.8초 |
| backend `python -m pytest -q -p no:cacheprovider` | 영문 임시 경로에서 149 passed, 2 xfailed, 5 warnings, 12.56초 |

교차 편집 검사는 실제 두 계정의 2D↔3D 잠금·양방향 변환·preview·충돌·재연결·SQLite 재조회를 확인했다. `test:e2e:integration`은 Day 10~12 일반 통합 검사이며, 교차 편집의 새 명령은 `test:e2e:cross-editor`다. 이번 변경에서는 Auth 및 교차 편집과 위 기본 검사를 실행했다.

## 환경과 한계

- 최초 `npm ci`는 기존 5173 Vite 서버의 esbuild 실행 파일 잠금 때문에 EPERM이었다. 해당 개발 서버를 중지한 뒤 재설치는 통과했다.
- 원래 한글 프로젝트 경로의 전체 pytest는 148 passed / 1 failed / 2 xfailed였다. `test_official_fixture_detects_internal_axes_and_bounded_meters`에서 `cv2.imread`가 이미지 대신 `None`을 반환했다. backend/contracts/fixtures를 그대로 영문 임시 경로에 복사해 전체 검사를 통과시켰다. 저장소의 서버·테스트·fixture는 변경하지 않았다. 한글 경로에서의 직접 pytest 문제는 남아 있다.
- 기존 ADR-0001 finish/revoke 422 계약 공백 2건은 xfail로 남는다. 공통 계약 변경은 없다.
- 같은 PC의 브라우저 context 검증이며 외부 실제 기기 2대/EC2/S3 수용 검사를 의미하지 않는다. AWS 비용 변화는 없다.
