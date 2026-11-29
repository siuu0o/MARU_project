# 작품 카탈로그 · 사이드바 후속 결과

> 위치·스타일 후속: `feature/a-sidebar-toggle-placement`에서 햄버거를 사이드바 상단 오른쪽으로 이동했다. 배경은 기존 사이드바와 같은 `#fffdfa`, 테두리·그림자·호버 변화 없음. 1440/1000/390px 실제 화면에서 상단/오른쪽 간격 8px와 색상 일치 확인. 숨김 시 복원 버튼은 좌상단에 유지한다. 기존 토글 회귀 1 passed, 타입 검사·최종 build 3.91초 성공. 아래 화면 캡처는 위치 조정 전 기록이다.

2026-11-29 KST. 기준은 최신 B 통합 `2267c51`, 작업 브랜치 `feature/a-catalog-actions-sidebar`. 원본 작업 폴더의 미커밋 변경을 보존하고 기존 A worktree에서 구현했다.

## 구현

- 2D/3D 공통 작품 카탈로그에 작품별 `⋮` 메뉴와 수정/삭제 명령을 추가했다. 작품 선택 버튼과 분리해 메뉴 클릭만으로 잠금을 획득하거나 배치 초안을 만들지 않는다. Escape·외부 클릭·취소와 포커스 복귀를 지원한다.
- 수정은 기존 PATCH 계약의 **작품 이름**이다. 1~120자, trim/공백 검사, 회원 세션·CSRF를 사용한다. 파일·종류 교체 필드를 임의 추가하지 않았다. 기존 위치/크기/회전은 작품 속성에서 편집한다. 이름 수정은 배치·시안 버전과 현재 미저장 초안을 유지한다.
- 삭제 확인 후 기존 DELETE를 호출한다. 모든 시안의 미배치 조건을 서버가 검사한다. `409 ARTWORK_PLACED`이면 시트를 유지하고 각 시안의 ‘배치만 제거’ 사용을 안내한다. 배치를 자동 삭제하거나 다른 시안을 연쇄 변경하지 않는다. 성공하면 캐시·카탈로그를 갱신하고 삭제한 작품의 선택/초안/내 잠금을 정리한다.
- 공개·조회 권한·연결 미준비 시 메뉴 실행을 막으며 API 오류를 표시한다. 클라이언트 제한과 별개로 실제 서버 공개 잠금도 유지한다.
- 헤더에 햄버거 토글을 추가했다. 숨기면 사이드바를 화면과 키보드 탐색에서 제외하고 본문이 넓어진다. 햄버거는 그대로 남아 복원한다. 편집기를 재마운트하지 않아 초안을 유지하며, 브라우저 표시 설정만 localStorage에 보관한다. 전시/배치 데이터는 저장하지 않는다.

## 실행 결과

Node24.22.3 / Edge headless / Windows. 사용자 로컬 4180/4181을 유지하고 실서버 검사는 별도 4280/4281 임시 DB·loopback object store를 사용했다.

| 검사 | 결과 |
| --- | --- |
| `npm ci` | 동일 package.json/lockfile의 격리 설치 성공, 148 packages/audit 0. 실행 중인 로컬 서버의 node_modules 보존 |
| `npm run typecheck`, `npm run build` | 성공, 최종 build 3.71초. 기존 큰 chunk 경고 유지 |
| `npm test` | **25 passed** |
| `test:e2e -- tests/v3/browser/catalog-sidebar.spec.ts --output=docs/test-results/p2-browser-artifacts` | **2 passed, 9.0초**. 1440/390 폭의 토글, 확대된 캔버스, 초안 유지, 재접속·다른 화면에서 숨김 설정 유지, 메뉴 단독 실행·Escape·외부 클릭·공백 차단·공개 제한 |
| 기존 `canvas-controls.spec.ts` | **3 passed**. 2D 패널/중앙 배치와 3D 카메라·이동·회전 회귀 |
| `test:e2e:p1 -- --grep 'catalog kebab'` | **1 passed, 17.0초**. 실제 이름 PATCH 200/CSRF·trim, A/B 배치/버전 불변, A만 제거 후 DELETE 409, B도 제거 후 DELETE 204, 미배치 작품 선택 중 삭제 시 초안 정리·새로고침 유지, 공개 API PATCH 409 |
| 원래 로컬 미리보기 | 동일 계정·임시 전시 2개/작품 3개 보존. 실제 케밥/이름 창/햄버거 확인. 확인용 계정의 작품 수정·삭제는 실행하지 않음 |
| backend/공통 계약 | 변경 없음. 기준 B와 동일한 소스의 직전 전체 검사 **178 passed / 2 xfailed** 기록 유지. 이번 UI 변경에 대해 백엔드 전체를 반복 실행하지 않음 |

초기 메뉴 테스트에서 브라우저가 summary를 generic으로 노출해 접근성 조회가 실패했다. 트리거 역할·펼침 상태를 명시한 뒤 수정·삭제·키보드 테스트가 모두 통과했다. 토큰/쿠키/전체 trace는 커밋하지 않았다.

화면 증거: [작품 메뉴](test-results/catalog-sidebar/catalog-menu.png), [사이드바 숨김](test-results/catalog-sidebar/sidebar-hidden.png).

변경 파일은 `src/features/editor2d/{ArtworkActions,EditorWorkspace}.tsx`, `src/App.tsx`, `src/v3.css`, 관련 브라우저/실서버 테스트·이 문서다. backend/contracts/infra/fixtures/생성 타입/의존성 변경 및 AWS 서비스·비용 변화 없음. EC2 재배포는 이번 작업에서 수행하지 않았다.
