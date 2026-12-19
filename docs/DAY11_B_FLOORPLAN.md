# Day 11 B 작업 결과와 다음 시작점

기록일: 2026-11-26 (Asia/Seoul).

## Git 기준

- Day 8 통합: `feature/b-day8-integration` @ `bb0f5041fe7fc86474910fed66a418ba86954357`.
- 배포 준비: `feature/b-day9-deployment` @ `5a3a26ea778d6a6528cc5785e6564caba81cbd55`.
- 이번 브랜치: `feature/b-day11-floorplan`, 별도 worktree `/private/tmp/maru-day11-floorplan`.
- 시작 전 fetch 완료, 배포 브랜치 로컬/원격 SHA 동일함을 확인했다.
- 기존 worktree 경로들은 상당수가 prunable 상태다. 정리·삭제하지 않았다.
- 원본 `feature/b-ops-cloudwatch`의 12개 tracked 수정 및 5개 untracked 항목은 건드리지 않았다.
- develop/main 병합, 기존 이력 재작성, A Day 10 브랜치 병합은 수행하지 않았다.

## 구현과 검증

계획서는 Day 11~12 B 범위를 OpenCV 분석 및 Python A* worker로 묶는다.
이미 존재하는 구현을 재작성하지 않고 이번에는 도면 분석의 계획 차이만 보완했다.
시뮬레이션은 기존 `docs/test-results/AT-14.md` 및 `AT-15.md`의 로컬 증거가 있으므로 중복 실행하지 않았다.

수정 파일은 `backend/app/services/floorplan.py`, 관련 테스트 2개 파일과 이 결과 문서뿐이다.
전처리를 계획서의 adaptive threshold/morphology 방식으로 맞췄으며,
공식 fixture·저대비 입력·해상도/bbox 투영·선택 후보의 수동 보정 승인·재분석 DB 불변을 검증했다.
관련 **10 passed**, 계약/fixture 검사 통과. 상세 명령과 증거는 [AT-13](test-results/AT-13.md).

프론트엔드/공통 계약/fixture/의존성은 불변이다. 이번에는 전체 pytest와 프론트 빌드를 반복하지 않았다.
따라서 이번 변경은 B 도면 분석 로컬 검증이며 새 통합/배포 전체 완료 선언이 아니다.

## Day 9~10에서 이어지는 미해결/확인 사항

1. 실제 배치 저장 확인: 사용자 Chrome 캡처에서 PUT expectedVersion=11 → 응답 version=12,
   layoutVersion=13, wallId=`18584a9d-7f43-4ed2-bbb3-f8de4ad2c5e9-south`, offsetM=10.01.
   새로고침 뒤 GET placements도 같은 값이었다. 이 요청의 저장/재조회 값은 유지된다.
2. 화면 드래그와 저장 벽의 정합성: 이전 화면은 내부 벽 쪽에 보였으나 재조회 화면은 남쪽 외곽 벽이었다.
   `PlanCanvas.tsx`의 wall 드래그는 기존 p.wallId에 투영한다.
   Konva 드래그 표시와 이 투영 좌표의 불일치가 원인 후보이며 A의 재현/회귀 확인이 필요하다.
   B가 A 제품 코드를 수정하거나 모든 저장 오류의 원인을 확정한 것은 아니다.
3. 소유자 권한 양도: 현재 계약의 member 변경은 edit/view뿐이다. 새 owner 양도는 별도 합의/ADR이 필요하다.
4. 앞서 EC2 WS 종료 경로에서 관측한 `WebSocketDisconnected` 예외는 아직 수정하지 않았다.
   배치 표시 문제와의 인과관계도 확인되지 않았다. 별도 B 수정 브랜치에서 최소 재현 후 처리할 것.
5. Day 9~10 외부 두 기기 최종 수용 증거, 실제 백업·복구/운영 항목은 미확인 부분을 완료 처리하지 않는다.

## AWS를 끄고 진행해도 되는 범위

이번 로컬 분석에는 EC2/S3/Learner Lab 실행이 필요 없다.
사용자에게 터널 Ctrl+C → EC2 Stop → End Lab 순서를 안내했다. 실제 중지 여부는 사용자 확인 전 미확인이다.
인스턴스 Terminate나 S3 삭제를 안내하지 않았다. EBS/S3 보관 비용은 계속 발생할 수 있다.

마지막 사용자 제공 EC2 public IPv4는 `184.73.130.100`,
현재 세션 터널은 `https://abc-shipments-saver-becoming.trycloudflare.com`이었다.
재시작하면 IP/터널 주소가 달라질 수 있다. 서버 배포는 과거 archive 기반이며 Git checkout이 아니다.
이번 브랜치 수정은 **EC2에 배포하지 않았다**.

## 다음 단계

- A: 별도 소유 영역에서 캔버스 wall 드래그 표시/저장 좌표 정합성 확인.
- A와 B: 이번 서버 후보 응답을 실제 보정 UI에서 승인하고 Scene을 재조회하는 AT-13 통합 검증.
- B Day 12: 기존 A* worker/queue 구현 및 증거를 우선 재사용해 누락만 점검.
  EC2 worker 설치·S3 결과 저장·100×2×10 실측 시점에만 Lab을 다시 켠다.
- 그 전까지 Day 11 서버 변경은 이 기능 브랜치에서 보존하고 develop/main에 병합하지 않는다.
