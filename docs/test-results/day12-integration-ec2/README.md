# Day 12 통합본 EC2 배포와 실제 S3 도면 분석 (AT-13)

검증일: 2026-11-26 KST (UTC 12:00~12:06), 담당 B. 원본 요약: [summary.json](summary.json).

## 배포

- 대상: 기존 `maru-server` (`i-0feb6a880d3e8c1e7`, t3.small). 새 public IP (Stop/Start로 변경).
  호스트 키는 기존 HostKeyAlias로 StrictHostKeyChecking 통과.
  SSH timeout → 사용자가 `maru-sg` SSH(22) 기존 규칙의 소스를 현재 IP/32로 수정 후 접속. 다른 포트는 열지 않았다.
- **EC2 전원 재기동 후 자동 기동 확인:** 첫 접속 시 uptime 3분, `maru-api`·`nginx`·`maru-worker` 모두 수동 조작 없이 active.
- 서버 파일과 `feature/b-day12-integration @ 0813cf4`의 backend/infra/contracts/fixtures를 SHA-256으로 비교:
  제품 코드 차이는 Day 11 `backend/app/services/floorplan.py` 하나. requirements·migration 동일 → pip/Alembic 미실행.
- 배포 전 SQLite backup API 스냅샷 `/var/lib/maru/backups/pre-day12-integration-20261126T120221Z.db` (integrity ok).
  큐에 queued/running 작업 없음 확인.
- 교체: `floorplan.py`, 관련 테스트 3개, worker unit 원본(설치된 unit과 동일), `frontend/dist` 전체(통합 HEAD에서 Node 24.22.3로 빌드).
  기존 파일은 `/opt/maru/.rollback/20261126T120221Z/`에 보관. `maru-api`만 재시작 (worker 코드 불변, NRestarts=0).
- 배포 후 서버 파일 76개 해시가 통합본과 전부 일치. tar에 섞인 macOS `._*` 메타데이터 5개는 삭제.
- 기존 row 수(전시3/권한1/시안6/벽13/문3/작품2/asset2/placement3/시뮬레이션 run4·result6/사용자3) 배포 전후 동일, quick_check ok.
- 서버 기록: `/opt/maru/deployment-manifest-day12-integration.json`. 기존 `deployment-manifest.json`은 그대로 둠.
- **롤백:** `.rollback/<TS>/`의 `floorplan.py`와 `frontend/dist`를 되돌린 뒤 `systemctl restart maru-api`.

## AT-13 실제 S3 도면 분석 — 통과

`backend/tools/verify_ec2_floorplan.py`를 EC2 loopback에서 서비스 환경/`maru` 계정으로 실행.
기존 `Probe`로 HTTP 11건 모두 고정 계약 요청·응답 검증. 전용 비공개 전시/검증 계정 1개 생성(남겨 둠).

1. 공식 fixture `floorplan_orthogonal.png`를 purpose=floorplan으로 **실제 private S3 presigned PUT** → complete 200.
2. analyze (12×8 m, 1200×800 px) → 200, 후보 8개, source=detected, 수동 확인 경고. 서버 처리 0.235초.
3. 분석 직후 geometry 불변 (version 1, 외곽 4벽).
4. 내부 수평 후보 1개를 0.1 m 보정해 PUT geometry → 200, version 2, 5벽, 승인 벽 값 정확히 일치.
5. 재분석 200 후 geometry 전체 불변.

## 범위 밖 / 남은 것

- 브라우저 UI로 EC2에서 도면 보정을 조작한 것은 아니다 (UI 흐름은 로컬 실서버 E2E와 A 기록으로 검증).
  외부 HTTPS가 없어 브라우저 Secure 쿠키 검증 불가 — AT-20 외부 두 기기와 함께 남음.
- 실제 사용자 도면 다양성/정확도는 검증하지 않았다. confidence는 힌트다.
