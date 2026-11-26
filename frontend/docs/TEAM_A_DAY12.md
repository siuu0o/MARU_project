# 팀원 A · Day 11~12 결과

기준일: 2026-11-26 (Asia/Seoul). 기준 브랜치: `feature/a-day10-integration`. 범위: `MARU_MASTER_PLAN_v3.md` §13 Day 11~12, M03/M04/M11, AT-13.

## 구현

- 공간 편집 모달에서 PNG/JPEG/WebP 도면을 업로드하고 `floorplans/analyze`를 호출한다. 이미지 영역, 후보 위치·신뢰도·경고를 표시한다. 후보를 제외하거나 미터 좌표를 보정하고 편집 목록에 추가한 뒤 기존 `PUT geometry`로 확정한다. 분석만으로 DB는 바뀌지 않는다.
- 시뮬레이션 화면에서 서로 다른 A/B 시안과 계약 범위의 입력값을 선택해 `POST /simulations/compare`를 호출한다. `GET /simulations/{runId}`로 상태를 조회하고 완료된 경우에만 `GET /results`의 실제 지표를 막대 그래프로 보여준다. 실행 ID는 URL에 남겨 새로고침 후 조회할 수 있다. 히트맵·경로 JSON은 서버 URL로 제공한다.
- 공유 계약, 생성 타입, backend, infra는 변경하지 않았다. 이전 로컬 변경인 루트 README와 `frontend/docs/NODE24_MIGRATION.md`는 그대로 두었다.

## 검증

| 명령 | 결과 |
|---|---|
| `npm ci` | 148 packages, 성공 |
| `npm run typecheck` | 성공 |
| `npm run build` | 성공, 기존 큰 chunk 경고 |
| `npm test` | 16 passed |
| `npm run test:e2e` | 12 passed |
| `npm run test:e2e:integration` | 7 passed |
| backend `pytest -q -p no:cacheprovider` | 134 passed, 2 xfailed |

도면 후보 선택·보정·저장 전후 실제 DB 조회는 [AT-13 기록](../../docs/test-results/AT-13.md)에 남겼다. 시뮬레이션 실제 API 요청은 `202 queued`, 새로고침 후 같은 실행 상태 조회까지 확인했다. 완료 결과 그래프는 계약 형식의 브라우저 fixture로 확인했다. 로컬 통합 검사에는 worker가 없으므로 실제 A* 완료 결과의 브라우저 표시는 아직 공동 검증 대상이다. 로컬 기본 서버에는 S3 설정이 없어 도면 업로드는 테스트 전용 저장소 또는 승인된 private S3 환경에서 실행해야 한다. AWS 비용 변화는 없다.
