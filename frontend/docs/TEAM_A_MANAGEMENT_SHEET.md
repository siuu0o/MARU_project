# 내 전시 카드 · 전시 관리 바텀시트

2026-11-26 (Asia/Seoul). `feature/b-day12-integration @ 6a94edb`에서 `feature/a-exhibition-management-sheet`로 분기했다. 통합 결과는 `docs/DAY12_AB_INTEGRATION.md`를 확인했다.

## 동작

- `/mine`의 기존 전시 카드에서 **전시 관리**를 누르면 목록 URL과 배경을 유지하고 해당 전시의 바텀시트를 연다. 홈의 내가 참여 중인 전시 카드에도 동일하게 적용한다.
- 전시 크기·공개 상태·내 권한, 기본 정보 편집·저장, 최종 시안·공개 전환, 참여자 권한 변경·제거·초대 링크를 기존 관리 컴포넌트와 REST 호출로 제공한다. 기존 직접 관리 URL도 유지한다.
- 조회 전용·관리자 권한 제한을 유지한다. 서버 오류는 시트 안에서 표시하고 저장 후 관련 쿼리와 목록을 갱신한다. 시트 하단에서 2D/3D 편집으로 이동할 수 있다.
- 기존 바텀시트 스타일·dialog를 재사용한다. 모바일에서 세로 스크롤이 가능하며 닫기/Escape 후 원래 카드 버튼으로 포커스가 돌아간다.

변경 파일: `src/pages/HomePage.tsx`, `src/pages/ExhibitionPage.tsx`, `tests/v3/browser/editor.spec.ts`, `tests/v3/integration-browser/editor-server.spec.ts`, 이 문서. backend/contracts/fixtures/생성 타입은 변경하지 않았다. 기존 사용자 README 변경은 제외한다.

## 검증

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
