# Day 12 B — 실제 EC2 worker 수용 검증

검증일: 2026-11-26 KST (서버 로그 UTC 2026-11-25), 담당 B.
결과: **B 서버 범위 통과**. A의 React 비교 UI 테스트는 별도다.

## 실행 기준과 환경

- 브랜치 `feature/b-day12-worker`, 배포 준비 기준 `330e65652da9820c62281dbaff196e621ee0a5ca`.
- 인스턴스 `i-0feb6a880d3e8c1e7`, `t3.small` (IMDSv2로 실제 확인).
- Linux x86_64, Python 3.12.3, 2 logical vCPU, 실제 MemTotal 1,951,708 KiB.
- 기존 `/opt/maru`는 과거 archive 배포이며 전체 Day 12 브랜치 checkout이 아니다.
  기존 엔진/worker/비교 API/benchmark 4개 파일은 이번 기준과 SHA-256이 동일했다.
  새로 설치한 제품 설정은 `maru-worker.service`뿐이다. Day 11 OpenCV 변경은 배포하지 않았다.
- 동일 API/worker 환경 파일, file SQLite `/var/lib/maru/maru.db`, private S3
  `maru-ialim-assets-20261121` (`us-east-1`), 기존 LabRole 사용. 새 키/IAM 정책 없음.
- 실행 전 simulation queue는 비어 있었고 DB quick_check/integrity_check 모두 ok.

## 실제 배포와 검증

1. SQLite backup API로 `/var/lib/maru/day12-evidence/pre-worker-20261125T171359Z.db`
   스냅샷 생성 및 integrity_check=ok. 백업은 EC2에만 있고 Git에는 없다.
2. worker unit 설치 → `systemd-analyze verify` 통과 → daemon-reload → enable/start.
3. 별도 비공개 `DAY12 B 검증 …` 전시/임시 검증 계정 생성.
   실제 PNG presigned PUT → complete → 작품 등록 → 실제 WS 잠금/REST Placement 저장,
   A 시안 복제 후 B의 좌표를 달리 저장했다. 메타데이터 seed나 S3 대역이 아니다.
4. compare 202/queued → 실제 단일 worker 계산 → completed/progress=1 → results 200.
   각 시안 heatmap/path JSON 총 4개가 실제 S3 HTTPS에서 200으로 읽혔다.
   서명 없는 같은 object URL은 403이었다.
5. 100명×2안×10회, seed=42 요청을 2회 수행하되 두 번째는 A/B 요청 순서를 뒤집었다.
   모든 지표·히트맵·경로 JSON이 동일했다. artifact hash도 동일하다.
6. 별도 검증 run이 실제 running인 것을 확인하고, 다른 queued/running 작업이 없음을 확인한 후
   worker만 stop/start. 해당 run이 failed:WORKER_INTERRUPTED, results 409가 되었고,
   이후 새 2명×2안×1회 작업은 completed였다. 기존 API/nginx는 중지하지 않았다.
7. 동일 lockfile에 추가 flock 시도 → exit 75. 중복 Python worker는 실행되지 않았다.
8. 최종 API/nginx/worker 모두 active, worker NRestarts=0, API health 200.

`backend/tools/verify_ec2_simulation.py`가 기존 `run_live_3d_placement_smoke.py`의
계약 검사/HTTP/WS 도구를 재사용했다. **실제 HTTP 71건**의 요청·응답이 고정 계약을 통과했다.
이는 전체 REST 47개 operation을 이번에 재검증했다는 뜻이 아니다.
재실행 시 별도 전시가 생기며 worker를 stop/start하므로 사용 중인 환경에서 무심코 반복 실행하지 않는다.

## AT-15 실측

| 측정 구분 | 결과 |
| --- | --- |
| 공식 fixture A/B, 엔진 benchmark 100명×2안×10회 | **7.208초**, 1회 성공/0회 실패 |
| 실제 API 큐 제출부터 S3 결과 읽기까지, 별도 PNG 전시 | **11.395초**, 정상 완료 |
| 같은 입력/seed, A/B 순서 변경 후 같은 왕복 | **11.378초**, 정상 완료·결과 동일 |

왕복 시간은 polling/네트워크/큐/업로드·다운로드를 포함하고, 엔진 benchmark와 동일 입력도 아니다.
따라서 둘의 차이를 순수 S3 지연으로 해석하면 안 된다. 한정된 표본이며 처리 시간 보장값이 아니다.
100×2×10 정상 큐 요청은 2회 중 예상치 못한 실패 0건, 추가 소규모 재실행도 성공했다.
의도적으로 중단한 1건은 오류율에 섞지 않는다.
기존 benchmark의 장애물 미통과·completedVisitors=100 검증도 실제 EC2 실행에서 통과했다.
공식 fixture의 GLB는 여기서 시뮬레이션 장애물 데이터로 쓰였으며 실제 GLB 업로드/렌더링을 시험한 것은 아니다.

## 기존 데이터 보존과 증거

실행 전 백업의 기존 행과 실행 후 DB를 ID 기준으로 비교해 모두 일치했다:
전시 2, 참여 권한 1, 시안 4, 벽 9, 문 2, 작품 1, asset 1, placement 1.
검증 전용 계정/전시/작품/결과 object는 추가되어 있으며 기존 사용자 데이터를 삭제하지 않았다.
시험용 데이터는 추가 실증 자료로 남겨 두었다. 추후 정리 시 이 전용 ID/prefix만 확인해 정리한다.

기계 정보·측정값·run ID·artifact hash·71개 상태 기록은 [summary.json](summary.json).
인증 쿠키/비밀번호/CSRF/잠금 토큰/AWS 키/presigned URL/DB 파일은 증거에 포함하지 않았다.
최종 unit hash 및 검증 도구 hash도 요약에 있다.

## 범위와 남은 사항

- API/WS는 EC2 내부 `127.0.0.1`로 호출하고 SSH로만 조작했다.
  Secure 쿠키 설정을 끄지 않고 로컬 프로브가 인증 쿠키를 명시적으로 전달했다.
  이 절차는 브라우저 Secure 쿠키·외부 HTTPS/WSS 수용 검증이 아니다.
- 새 Cloudflare Quick Tunnel 생성은 자동 승인 검토에서 제3자 외부 노출 이유로 거절됐다.
  터널을 만들거나 우회 노출하지 않고 loopback 검증으로 진행했다. 외부 HTTPS 검증은 이번에 수행하지 않았다.
- 서비스 stop/start 복구와 EC2 전원 중지/재기동은 다르다. 이번에는 전자만 수행했다.
- A의 실제 비교 UI, wall drag 표시 정합성, Day 9~10 외부 두 기기 수용 항목은 별도로 남는다.
- 기존 모델의 조각 관람 목표 정의 한계는 AT-14와 동일하며 계약을 임의 변경하지 않았다.
- 실제 S3 정상 경로를 검증했다. AWS 장애를 강제로 발생시키지 않았고,
  S3 실패 시 DB rollback 증거는 기존 로컬 fault injection 검사 7 passed를 재사용한다.

검증 종료 후 EC2를 자동 중지하지 않았다. 사용자는 터널이 있다면 종료하고,
EC2 Stop → End Lab 순서로 마무리할 수 있다. Terminate나 DB/S3 삭제는 하지 않는다.
