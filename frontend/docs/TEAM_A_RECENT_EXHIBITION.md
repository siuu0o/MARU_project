# 최근 편집 전시 · 사이드바 바로가기

2026-11-26 KST. 브랜치 `feature/a-recent-exhibition-navigation`.
최신 통합 `feature/b-day12-integration @ 6a94edb`를 포함한 A 관리 시트 후속 `d097c68`에서 분기했다. 과거 A 분기점을 사용하지 않았다.

## 동작과 범위

- 내 전시의 하위 메뉴는 계정별로 마지막에 연 2D/3D 편집기의 전시를 기억한다. 2D·3D·시뮬레이션·분석·출력은 해당 전시 경로로 연결한다.
- 전시 관리는 `/mine?manage=<id>`에서 목록 위에 해당 전시 관리 시트를 연다. 시트 닫기는 목록으로 돌아간다. 내 전시 상위 메뉴는 기존대로 목록을 연다.
- 홈/목록 이동과 새로고침 후에도 이력을 유지한다. 전시가 바뀌면 이전 전시의 layout/run query를 전달하지 않는다.
- 브라우저 localStorage에는 계정별 전시 ID만 기록한다. 인증·권한·전시·배치 데이터는 저장하지 않는다. 최근 ID를 서버 `scope=mine` 목록과 대조하며, 목록에 없으면 폐기하고 내 전시 목록으로 연결한다. 다른 계정의 이력을 읽지 않는다.
- 이력이 없으면 모든 하위 메뉴는 목록으로 연결한다. 처음 2D/3D 편집기로 진입한 뒤부터 기억한다. 다른 브라우저/기기의 편집 이력은 공유하지 않는다.
- backend/contracts/fixtures/생성 타입은 변경하지 않았다. 기존 사용자 README 변경은 제외했다.

## 검증

Windows, Node24, Edge headless.

| 명령 | 결과 |
| --- | --- |
| `npm run typecheck` | PASS |
| `npm run build` | PASS, 기존 큰 chunk 경고 |
| `npm run test:e2e -- --grep 'sidebar groups\|recent exhibition'` | 2 passed, 14.4초 |
| `npm run test:e2e:integration -- --grep 'exhibition card bottom sheet'` | 1 passed, 11.7초 |
| `npm run test:e2e:auth` | 3 passed, 13.8초 |

fixture 회귀는 편집 → 홈 → 새로고침 → 내 전시 하위 링크의 대상/재진입, 관리 시트 열기, 다른 사용자 키 무시, 접근 불가 ID 폐기를 확인한다. 실제 서버 회귀는 정보·권한 저장에 더해 2D 편집 → 목록 → 새로고침 → 최근 전시 재진입과 WS 연결을 확인한다. 첫 실서버 회귀는 앞 단계의 모바일 390px viewport에서 사이드바 텍스트가 숨겨져 실패했다. 모바일 검사를 마친 뒤 데스크톱 viewport를 복원해 최종 통과했다. 제품 권한 검사나 테스트 assertion은 완화하지 않았다.

의존성·백엔드가 동일하므로 이 세션의 기존 `npm ci`, 단위 16개와 백엔드 149 passed / 2 xfailed 기록을 재사용했다. 실제 서버 검사는 임시 DB를 사용하며 외부 두 기기/EC2 검증은 아니다. AWS 비용 변화 없음.
