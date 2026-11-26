# 내 전시 카드 · 전시 관리 바텀시트

2026-11-26 (Asia/Seoul). `feature/b-day12-integration @ 6a94edb`에서 `feature/a-exhibition-management-sheet`로 분기했다. 통합 결과는 `docs/DAY12_AB_INTEGRATION.md`를 확인했다.

## 동작

- `/mine`의 기존 전시 카드에서 **전시 관리**를 누르면 목록 URL과 배경을 유지하고 해당 전시의 바텀시트를 연다. 홈의 내가 참여 중인 전시 카드에도 동일하게 적용한다.
- 전시 크기·공개 상태·내 권한, 기본 정보 편집·저장, 최종 시안·공개 전환, 참여자 권한 변경·제거·초대 링크를 기존 관리 컴포넌트와 REST 호출로 제공한다. 기존 직접 관리 URL도 유지한다.
- 조회 전용·관리자 권한 제한을 유지한다. 서버 오류는 시트 안에서 표시하고 저장 후 관련 쿼리와 목록을 갱신한다. 시트 하단의 **전시 편집** 버튼에서 해당 전시의 2D 편집기로 이동한다.
- **내 전시 → 전시 관리** 메뉴는 전시 선택 여부와 관계없이 `/mine`의 내 전시 목록을 연다. 개별 전시 관리 내용은 카드 버튼으로 여는 시트에서 제공한다. 편집 화면의 **관리** 버튼도 목록으로 돌아간다.
- 기존 바텀시트 스타일·dialog를 재사용한다. 모바일에서 세로 스크롤이 가능하며 닫기/Escape 후 원래 카드 버튼으로 포커스가 돌아간다.

변경 파일: `src/App.tsx`, `src/pages/HomePage.tsx`, `src/pages/ExhibitionPage.tsx`, `tests/v3/browser/editor.spec.ts`, `tests/v3/integration-browser/editor-server.spec.ts`, 이 문서. backend/contracts/fixtures/생성 타입은 변경하지 않았다. 기존 사용자 README 변경은 제외한다.

## 사용자 흐름 정정 후 회귀

동일 기능 브랜치에서 목록 메뉴와 전시 편집 버튼을 정정했다. `npm run test:e2e -- --grep 'sidebar groups|exhibition information'` **2 passed (9.9초)**. `npm run test:e2e:integration -- --grep 'exhibition card bottom sheet'` **1 passed (10.0초)**. 실제 서버 검사는 정보·권한 저장/조회 전용 확인에 더해 시트의 **전시 편집** → 해당 2D 편집기 연결 → **관리** → 목록 복귀를 확인한다. 아래 전체 검사 기록은 정정 전 동일 기능의 검증이며, 의존성·백엔드·단위 코드가 같아 기존 `npm ci`/pytest/단위 결과를 재사용한다.

## 검증

### 2열 배치 후속 수정

전시 기본 정보는 왼쪽, 참여자 및 권한 관리는 오른쪽에 배치했다. 관리 시트만 최대 1080px로 넓혔으며, 700px 이하에서는 세로로 쌓인다. 다른 정보 모달과 저장·권한 처리 로직은 유지한다.

실행 중인 로컬 Vite에 fixture를 연결한 Edge 확인에서 1440px 화면의 두 열 시작 y좌표가 같고, 오른쪽 열이 왼쪽 열보다 오른쪽에 있는 것을 확인했다. 390px 화면에서는 같은 x좌표에 세로로 배치되고 넘침 없이 표시됐다. 데스크톱 캡처도 시각 확인했다. 타입 검사·빌드 성공. 의존성·backend가 같아 앞선 `npm ci` 및 pytest 결과를 재사용하며 새 테스트 코드는 추가하지 않았다.

흐름 정정 후 `npm run test:e2e:auth`도 **3 passed (12.4초)**이며, 최종 `npm run typecheck`와 `npm run build`도 성공했다 (기존 큰 chunk 경고 유지).

Windows, Node 24.22.3/npm 11.19.1, Edge headless.

| 명령 | 결과 |
| --- | --- |
| `npm ci` | 148 packages, 성공 |
| `npm run typecheck` | 성공 |
| `npm run build` | 성공, 기존 큰 chunk 경고 유지 |
| `npm test` | 16 passed |
| `npm run test:e2e` | 14 passed, 42.8초 |
| `npm run test:e2e:integration` | 8 passed, 51.3초 |
| `npm run test:e2e:auth` | 3 passed, 12.5초 |
| backend `python -m pytest -q -p no:cacheprovider` | 149 passed, 2 xfailed, 5 warnings, 24.27초 |

새 실서버 회귀는 기존 카드에서 시트 열기 → 목록 URL 유지 → 참여자 edit→view 변경 → 이름 저장·목록 반영 → 모바일 하단 위치 → Escape·포커스 복원 → 재열기 → 다른 조회 전용 계정에서 편집/초대 비활성화를 검사한다. 390×844 모바일 화면 캡처를 확인했다. 기존 직접 관리 화면의 정보 시트·저장 회귀도 통과했다.

백엔드는 Windows OpenCV의 기존 한글 경로 읽기 문제를 피하기 위해 backend/contracts/fixtures를 변경 없이 영문 임시 경로로 복사해 실행했다. 기존 ADR-0001 계약 공백 2건은 xfail이다. 실제 서버 통합 검사는 임시 SQLite와 테스트 전용 loopback 저장소를 사용하므로 EC2/실제 S3 수용 결과를 의미하지 않는다. AWS 비용 변화는 없다.
