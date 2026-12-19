# 2D 패널·중앙 정렬 / 3D 작품 드래그

2026-11-29 KST. 브랜치 `feature/a-editor-controls-integration`.
최신 `origin/feature/b-day13-integration @ 86ae771`에서 별도 worktree `.worktrees/a-editor-controls`를 만들고, 기존 A 관리 시트·최근 전시 이동 `93bd3d1`을 충돌 없이 병합했다. 원래 작업 폴더의 README·미커밋 초안·생성된 캡처는 변경하지 않고 보존했다. 해당 초안을 재사용하고 아래 GLB 드래그 결함을 추가 수정했다.

## 동작

- 2D workspace의 세 패널을 같은 grid 행 높이로 늘린다. 중앙 패널만 길어지는 기존 `align-items:start`를 보완했다.
- 평면도는 실제 canvas의 가로·세로 크기와 공간의 미터 크기로 비율을 계산하고, 남은 여백을 양쪽에 반씩 배분한다. 최초 진입과 브라우저 폭 변경 시 가운데에 배치한다. 기존 pan/zoom과 미터 저장 좌표는 유지한다.
- 3D 카탈로그에서 작품을 선택하고 기존 WS 잠금·초안 준비가 끝나면 카메라를 고정한다. 작품을 드래그하면 이동한다. 벽 작품은 벽의 가로 방향과 높이, 바닥 작품은 x/z 평면에서 이동한다.
- **작품 회전** 도구 또는 **Shift+드래그**로 회전한다. 작품 이동/회전 도구에서 카메라는 움직이지 않는다.
- 전시장 배경/벽/바닥 클릭 또는 **전시장 조작** 버튼으로 OrbitControls를 복구한다. 회전·휠 확대·오른쪽 드래그 이동을 사용할 수 있다. 기존 작품은 배경 클릭으로 위치가 바뀌지 않으며, 신규 작품의 벽/바닥 클릭 배치는 유지한다.
- 드래그 직후 발생하는 click은 배치와 카메라 전환에서 제외한다. 실제 GLB 회전 종료점이 바닥에 닿을 때 위치가 함께 바뀌던 결함을 실서버에서 재현해 수정했다. 다음 새 pointerdown부터 정상 클릭을 처리한다.
- 드래그는 기존 `change → placement.preview` 경로로만 전달하며, 최종 저장은 기존 REST PUT/잠금/expectedVersion을 사용한다. backend/contracts/fixtures/생성 타입은 최신 B 기준과 동일하다.

직접 simulation URL 진입 시 최근 편집 이력이 없어 분석 메뉴가 목록으로 연결되던 기존 A 사이드바 초안도 재사용했다. 서버의 내 전시 목록에서 현재 전시 접근을 확인한 경우만 fallback으로 사용한다. 관리 화면 변경에 맞춰 통합 테스트의 초대·권한 절차는 목록 → 카드 바텀시트 → 전시 편집으로 갱신했다.

## 최종 검증

Windows, Node24.22.3/npm11.19.1, Edge headless/software WebGL. 실제 서버 검사는 변경하지 않은 B 앱·임시 SQLite·WS와 테스트용 loopback 객체 저장소를 사용한다.

| 명령 | 결과 |
| --- | --- |
| `npm ci` | 148 packages 설치 성공 |
| `npm run typecheck` | 성공 |
| `npm run build` | 성공, 최종 3.51초, 기존 큰 chunk 경고 유지 |
| `npm test` | 16 passed |
| `npm run test:e2e` | 18 passed, 최종 53.1초 |
| `npm run test:e2e:integration` | 8 passed, 최종 1.3분 |
| 최종 규칙 반영 후 `test:e2e:integration -- --grep 'upload PNG'` | 1 passed, 1.5분. 실제 GLB 이동·회전·저장 재확인 |
| `npm run test:e2e:cross-editor` | 1 passed, 48.4초 |
| `npm run test:e2e:2d:server` | 2 passed, 1.2분 |
| `tools/check_contracts.py` | PASS, 48 operations / 25 domain types / fixture 서명 |
| backend `pytest -q -p no:cacheprovider --tb=short` | **175 passed, 2 failed, 2 xfailed**, 27.38초. 아래 한계 참조 |

새 브라우저 회귀 3개는 1440/1600px 패널 높이 차이 2px 미만·중심 오차 1px 미만, 바닥 작품 이동·회전·카메라 고정과 복구 후 회전/확대/이동, 벽 작품의 벽 방향 이동·높이 변경을 확인한다. 회전으로 위치가 바뀌지 않는 것도 검사한다. 실제 GLB 회귀는 저장 전 GET scene 값 불변, 저장 후 변경된 x/z/회전/버전 일치를 확인한다. 중앙 정렬에 맞춰 기존 2D 마우스 검사 좌표도 갱신했다. 캡처를 직접 확인했다.

수정 파일: `src/App.tsx`, `src/features/editor2d/EditorWorkspace.tsx`, `PlanCanvas.tsx`, `src/features/editor3d/Editor3D.tsx`, `src/v3.css`, `tests/v3/browser/canvas-controls.spec.ts`, `editor.spec.ts`, `editor3d-helpers.ts`, `tests/v3/2d-server-browser/placement.spec.ts`, `tests/v3/integration-browser/editor-server.spec.ts`, 이 문서 (모두 frontend 아래).

## 남은 문제 / B 전달

전체 서비스 완료 판정은 아니다. 백엔드는 Windows OpenCV의 한글 경로 읽기 문제를 피하기 위해 backend/contracts/fixtures/infra를 그대로 영문 임시 경로에 복사해 실행했다. 최초 임시 복사에서 infra를 누락한 CloudWatch 실패는 복사 범위를 바로잡아 해소했다.

남는 2건은 `tests/test_verify_recovery.py::test_snapshot_then_verify_passes_and_reports_no_content`, `::test_verify_fails_on_domain_drift_and_tampered_backup`다. `backend/tools/verify_recovery.py`의 복원 DB 조회가 SQLite 연결을 닫지 않아 Windows에서 임시 `restored.db` 정리 시 WinError32가 발생한다. B 담당 코드로 수정하지 않았다. finish/revoke 422 관련 기존 계약 공백 2건은 xfail이다.

원본 폴더의 미커밋 변경은 별도 보존되어 있으므로 이 브랜치의 검증 결과와 혼동하지 않는다. EC2 배포·실제 외부 기기 두 대 검증은 수행하지 않았다. 웹 배포 반영에는 이 브랜치를 통합하고 프론트 dist를 재배포해야 한다. AWS 비용 변화 없음.
