# Day 13 EC2 세션 — 배포, AT-14/15(엔진 1.2.0), CloudWatch, AT-19

일시: 2026-11-29 KST (서버 UTC 2026-11-28 17:18~17:32), 담당 B. 인스턴스 `i-0feb6a880d3e8c1e7` t3.small (2 vCPU, 1.86 GiB).
SSH는 기존 HostKeyAlias 호스트 키 검증. 사용자가 SG SSH 소스를 현재 IP/32로 수정(다른 포트 미개방).

## 1. 배포 — `feature/b-day13-integration @ 0bd2b6f`

- 서버 vs 커밋 해시 비교: 바뀐 것은 서버 코드 5(`analysis_exports`, `geometry_layout`, `schemas`, `simulation/engine`, `ws/hub`),
  계약 2(`openapi.yaml`, `ws.protocol.md`), 도구·테스트, 프론트 dist. requirements·migration·systemd·nginx 불변 → pip/Alembic 미실행.
- 사전 스냅샷 `verify_recovery.py snapshot` (integrity ok, S3 참조 22). 큐 비어 있음 확인.
- tar는 `COPYFILE_DISABLE=1 --no-mac-metadata`로 생성(`._*` 0개). sha256 `349dc91d…63f4`.
- 교체 전 파일 `/opt/maru/.rollback/day13-20261128T172151Z/` 보관 → 교체 → `maru-api`+`maru-worker` 재시작(NRestarts 0), health 200.
- 서버 파일 85개 해시 = 커밋. 엔진 로드 버전 `maru-a-star-1.2.0`.
- **기존 데이터 불변:** 배포 후 `verify_recovery.py verify`로 15개 도메인 테이블 = 사전 스냅샷, 복원본 integrity ok·Alembic head.
- 기록: [deployment-manifest-day13.json](deployment-manifest-day13.json) (서버 `/opt/maru/deployment-manifest-day13.json`).

## 2. AT-14 / AT-15 — 엔진 1.2.0 (조각 감상, ADR-0002)

`verify_ec2_simulation.py --source-commit 0bd2b6f` (Day 12 도구 재사용, 커밋 인자만 추가). 결과 [simulation-1.2.0.json](simulation-1.2.0.json).

| 항목 | 결과 |
| --- | --- |
| 실제 PNG presigned PUT → complete → 작품, WS 잠금 + REST A/B 배치 | 통과 |
| 100명×2안×10회 seed 42, 요청 → 큐 → worker → private S3 결과 읽기 | **11.410초 / 10.867초** (A/B 순서 반대) |
| 두 실행의 결과(지표·히트맵·경로) | **artifact sha256 동일** `6d1d8c80…3504` |
| 서명 없는 S3 URL | 403 (비공개 유지) |
| worker 실행 중 stop/start | WORKER_INTERRUPTED 후 새 작업 completed |
| 공식 fixture 엔진 benchmark | **8.286초** (같은 세션 별도 측정 8.228초). 1.1.0은 7.208초 |
| 고정 계약 검증 HTTP | 70건 전부 통과 |

1.2.0은 조각도 감상 목표라 체류·이동이 늘어 계산 시간이 소폭 증가했다. 처리 시간 보장값이 아니다.

## 3. CloudWatch (M15) — 실제 수집 확인

- CloudWatch Agent `1.300075.0b2061` 설치, 저장소 `infra/cloudwatch/amazon-cloudwatch-agent.json` 적용(설정 검증 통과), systemd enable.
- 기존 LabRole로 **권한 거절 없음**. 에이전트 로그 경고 2건은 최초 전송 재시도였고 오류 없음.
- `verify_cloudwatch.py`: `/maru/api`, `/maru/worker` 로그 그룹에 스트림 `i-0feb6a880d3e8c1e7` 존재, 최근 이벤트 2.19분 전 → `verified: true`.
- 지표: 사용자 정의 `MARU/Host`의 `mem_used_percent`, `disk_used_percent` 수신, `AWS/EC2 CPUUtilization` 30분 3 datapoint.
  (에이전트 cpu 지표는 확인 시점 목록에 아직 없었음 — 콘솔 확인 대상.)
- 재가동 후 에이전트도 자동 기동(active).

## 4. AT-19 — 랩 중지 → 재가동 → 백업 복구: **통과**

1. 큐 확인(실행 중 없음) → `maru-worker`, `maru-api` stop → `verify_recovery.py snapshot --out /var/lib/maru/at19`
   ([at19-snapshot.json](at19-snapshot.json): 전시 6, 권한 1, 초대 4, 시안 11, 벽 27, 문 6, asset 7, 작품 6, 배치 11, 시뮬레이션 run 9·result 14, S3 참조 35).
2. 사용자가 콘솔에서 EC2 **Stop → Start** (새 public IP). 부팅 직후 `maru-api`·`nginx`·`maru-worker`·`amazon-cloudwatch-agent` 모두 자동 active, health 200.
3. `verify_recovery.py verify --s3` ([at19-verify.json](at19-verify.json)) → **pass: true**
   - 운영 DB 15개 도메인 테이블 = 중지 전 스냅샷(내용 해시), integrity ok
   - 백업 파일 불변, 임시 경로 복원본 integrity ok·Alembic head `949928de1d74`·내용 일치
   - 참조 S3 객체 35개 HEAD 전부 성공(누락 0)
   - 로그인 세션 수만 변동(정보 항목)

## 5. AT-20 — 미실시

터널(`trycloudflare`)과 S3 CORS를 새 주소로 맞추고 외부 health 200까지 준비했으나, 서로 다른 두 기기·두 계정 테스트는
회의 때 A와 함께 하기로 했다. 다음 세션에서 터널 주소가 바뀌므로 CORS도 다시 맞춘다.

## 6. 로그인 429 (ADR-0004) — EC2 실제 터널 경유 확인

- 배포: `rate_limit.py`, `api/auth.py`, `main.py`, `infra/nginx/maru.conf`(+테스트) 교체, `nginx -t` 통과 후 reload, `maru-api` 재시작.
  롤백 `/opt/maru/.rollback/login429-20261128T173738Z/` (기존 nginx 사이트 설정 포함). DB 변경 없음.
- Mac → Cloudflare 터널 → nginx → API, 존재하지 않는 `@example.com` 테스트 주소만 사용:
  - 같은 계정 실패 6회: `401 ×5 → 429`. 응답 `RATE_LIMITED`, `retryAfterSec 899`, `Retry-After: 899` 헤더가 Cloudflare를 거쳐 전달.
  - 같은 Mac IP에서 다른 계정들로 실패 누적 20회 후 새 계정: **429** (IP 제한).
  - 같은 시각 EC2 loopback(헤더 없음 → 127.0.0.1)에서 새 계정: **401** → 터널 사용자와 다른 IP로 구분됨.
    즉 nginx가 `Cf-Connecting-IP`를 전달해 실제 클라이언트 IP로 집계된다(변경 전에는 전원이 127.0.0.1).
- 시험으로 쌓인 카운터는 `maru-api` 재시작으로 초기화(메모리 저장, ADR-0004의 수용 한계)하고 정상 401을 확인했다.
