# Day 12 B — simulation worker 로컬 검증 및 배포 준비

검증일: 2026-11-26 (Asia/Seoul), 담당 B.
기준: 계획서 §11.2/§12.2 및 AT-14/15.

**최신 상태: 아래 로컬 준비 이후 실제 EC2 worker·SQLite·private S3 검증까지 통과했다.**
상세 실측은 [Day 12 EC2 결과](test-results/day12-ec2/README.md)와 [원본 안전 요약](test-results/day12-ec2/summary.json)을 따른다.
프론트 UI·외부 HTTPS/WSS·EC2 인스턴스 전원 재기동은 이번 검증 범위가 아니다.

## Git과 변경 범위

- `feature/b-day12-worker`, worktree `/private/tmp/maru-day12-worker`.
- 기준 `feature/b-day11-floorplan @ e8afd066917ced5b58ce0c37c2bc90a378da4bae`.
  생성 전 fetch 후 기준 브랜치 로컬/원격 일치를 확인했다.
- Day 11 변경을 누적 포함한다. PR에서 Day 12만 검토하려면 기준을 Day 11로 둔다.
  develop/main에 바로 병합하거나 이전 B 기능 브랜치를 중복 병합하지 않는다.
- 기존 A* 엔진/worker/비교 API가 구현되어 있으므로 재개발하지 않았다.
- 추가: `infra/systemd/maru-worker.service`, worker 테스트와 배포/결과 문서.
- frontend/contracts/fixtures/DB migration/의존성 변경 없음.
- 원본 worktree 미커밋 작업을 건드리지 않았고 EC2/AWS 리소스를 변경하지 않았다.

## 실제 실행한 검사

worktree 루트에서 기존 venv 사용:

```bash
PYTHONPATH=backend /Users/ialim/Desktop/3_2/CloudComputing/MARU/MARU_project/backend/.venv/bin/python -m pytest -q backend/tests/test_simulation_worker.py backend/tests/test_api.py::test_compare_api_queue_worker_and_result_polling
/Users/ialim/Desktop/3_2/CloudComputing/MARU/MARU_project/backend/.venv/bin/python tools/check_contracts.py
```

- **7 passed**, 기존 Starlette TestClient deprecation warning 1개.
- **PASS: 47 OpenAPI operations, 25 domain types, fixtures JSON and PNG/GLB signatures valid**.
- 최초 검사에서는 새 테스트가 path artifact를 `samplePaths`로 잘못 읽어 1개 실패했다.
  기존 엔진의 실제 형식 `repeatPaths[].samplePaths`로 테스트를 바로잡고,
  반복 수 및 경로 존재를 검증했다. 제품 출력 형식이나 기대 완료 상태는 변경하지 않았다.
- 전체 백엔드/브라우저/인증 테스트와 100×2×10 로컬 benchmark는 반복하지 않았다.
  이번에는 A* 계산 코드가 불변이다. 기존 seed/시안 순서 불변/장애물 검사와
  과거 로컬 성능 기록은 [AT-14](test-results/AT-14.md), [AT-15](test-results/AT-15.md)를 재사용한다.

| 요구사항 | 이번 증거 |
| --- | --- |
| SQLite queued 원자적 선점 | 파일 SQLite/WAL DB에 서로 다른 세션·스레드 2개가 경합, running 전이 승자 1개 |
| API와 분리한 worker 프로세스 | 새 Python 자식 프로세스가 같은 파일 DB 작업을 claim/계산, 부모 재조회에서 completed/progress=1 및 A/B 결과·경로·히트맵 확인 |
| 재시작 중단 복구 | running만 failed:WORKER_INTERRUPTED 처리, queued/completed/failed 유지, 복구 2회 멱등성 |
| S3 결과 쓰기 | 실제 계산 결과로 JSON 4개를 S3 대역에 전송, private bucket/key/content type 및 public ACL 미사용 확인 |
| S3 도중 실패 | 두 번째 시안 업로드 시 실패를 주입, failed:SIMULATION_FAILED 및 DB 결과 0건 확인 |
| 2초 progress commit 및 완료 전 상태 | fake clock 0/1/2.1/2.2초, progress .25/.25/.75/.99 후 artifact 저장 단계에서만 completed/1 |
| 비교 REST 계약 | 기존 TestClient 검사 재사용: compare 202, queued 조회, worker 계산, completed 및 두 시안 results 200. 고정 계약 응답 검사도 통과 |

S3 검사는 실제 AWS 호출이 아닌 transport 대역이다.
별도 프로세스 검사는 실제 A*와 파일 SQLite를 사용하지만 작은 합성 입력이다.
부하 성능이나 실제 군중 예측 정확도를 검증한 것은 아니다.

## 서비스 준비

추가한 unit은 기존 `maru` 사용자, `/etc/maru/maru.env`,
`/opt/maru/backend/.venv`, `/var/lib/maru/maru.db`, `/var/log/maru`를 재사용한다.
API와 독립된 단일 worker이며 `flock`으로 동일 경로를 쓰는 중복 실행을 막는다.
직접 module 실행으로 잠금을 우회하면 보호되지 않으므로 EC2에서는 unit을 사용한다.

Mac에는 `systemd-analyze`와 Linux `flock`이 없어 unit의 실제 기동은 검사하지 못했다.
설치·검증·시작 순서는 [AWS_RUNBOOK](AWS_RUNBOOK.md)의 Day 12 절에 있다.
현재 EC2는 archive 배포이므로 `git pull`하지 않고 검증된 파일을 전달해야 한다.

## 로컬 준비 당시 남았던 실제 환경 작업

1. EC2 unit 검증/설치 및 단일 worker 프로세스 실행 확인.
2. 실제 API의 비교 요청 → SQLite queue → worker → private S3 저장 → results URL JSON 읽기.
3. 검증용 작업으로 중단/재시작 후 WORKER_INTERRUPTED 및 서비스 재기동 확인.
4. t3.small에서 100명×2안×10반복 처리 시간·EC2 사양·실패 수 실측.
   계산 benchmark와 queue/S3 왕복 전체 시간을 구분해 기록한다.
5. A의 실제 비교 UI 연동 및 Day 9~10에 남은 UI/외부 두 기기 수용 검증.

S3 부분 업로드 후 실패하면 DB 결과는 rollback되지만 일부 object가 남을 수 있다.
실제 실패 run prefix의 잔여 object 정리는 별도 확인 사항이며 이번에 AWS 삭제 작업은 하지 않았다.
기존 AT-14의 조각 관람 목표 정의 한계도 그대로다. 이번에 계약/모델을 임의 확장하지 않았다.

위 목록 1~4의 worker 서비스 설치·실제 queue/S3·서비스 재시작 복구·EC2 성능 측정은
이후 실제 EC2에서 수행했다. 목록 5의 A UI 검증과 Day 9~10 미완료 항목은 별도다.
EC2 인스턴스 자체를 껐다 켜는 시험과 서비스 재시작 시험도 구분한다.
이번 검증 종료 시 API/nginx/worker 모두 active였으며 AWS 중지는 사용자에게 안내한다.
