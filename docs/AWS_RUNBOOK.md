# MARU AWS Learner Lab 배포·운영 Runbook v3.0

> **실제 실행 후 체크하는 문서**. 아래 명령은 권장 절차일 뿐이며 Learner Lab 계정의 EC2/S3/IAM/CloudWatch 권한과 현재 과금은 **실제 콘솔에서 확인해야 한다**. **강의자료 기준 본 학기 실습 예산 $50, 랩 세션 4시간 자동 종료**.

## 1. 최초 AWS 사전 확인(리소스 만들기 전에)

- [ ] Learner Lab `Start Lab`, 남은 credits $___, session 만료 시간 ___ 기록
- [ ] 현재 AWS 리전: ___ / 허용 EC2 AMI·타입: ___ / 가용 EBS 용량 ___
- [ ] S3 bucket 생성 권한: 예/아니오 / `s3:PutObject/GetObject/HeadObject` 수행 테스트: ___
- [ ] EC2 instance profile 또는 `LabRole`을 인스턴스에 연결할 수 있는지: ___ (정확한 role 이름은 실측)
- [ ] `boto3` 기본 credential chain에서 S3 접근 성공: ___
- [ ] CloudWatch Log Group/PutLogEvents 허용: ___ / 기본 EC2 CPU 지표 접근: ___
- [ ] 아웃바운드 HTTPS/Cloudflare tunnel 허용: ___ (실패 시 별도 HTTPS 방안 ADR)
- [ ] 기동/중지 비용을 확인하고 남은 작업 일수×예상 사용 시간을 기록: ___

권한 예비 확인(실제 앱 권한을 입증하려면 아래 read 테스트 뒤 **자기 버킷**으로만 테스트 객체 PUT/GET/HEAD/DELETE 수행):

```bash
aws sts get-caller-identity
aws configure list
aws s3api list-buckets          # 거절될 수 있음: 이 명령 실패만으로 S3 사용 불가능 판단 금지
```

> `aws configure`로 임시 키를 영구 파일에 저장하는 것을 기본 절차로 두지 않는다. EC2에 필요한 역할 연결을 먼저 확인한다. IAM 역할 생성·임의 정책 추가가 거절되면 억지로 우회하지 않는다.

## 2. 권장 한 대 구성

- Ubuntu Linux EC2 1대(가능한 인스턴스 유형을 보고 결정), EBS OS + `/var/lib/maru` 데이터 영속, private S3 bucket 1개.
- SG 인바운드: SSH 22 **현재 관리자 IP/32** (가능할 때); 8000 포트 공개 금지. HTTPS Quick Tunnel 사용 시 Nginx는 `127.0.0.1:8080`만 listen → 외부 80/443 개방 불필요. SSH는 공개 `0.0.0.0/0`보다 제한할 것.
- S3 Block Public Access 유지. 객체 prefix 예: `assets/floorplans/`, `assets/artworks/`, `assets/posters/`, `results/{runId}/`, `backups/`.
- DB `/var/lib/maru/maru.db`; 업로드 파일을 EC2 `/tmp`에 장기 보관하지 않음. JSON 시뮬레이션 결과는 S3.

## 3. EC2 설치 가이드(원격 Ubuntu CLI)

실제 프로젝트 저장소를 `/opt/maru`에 배치했다고 가정:

```bash
sudo apt-get update
sudo apt-get install -y nginx python3-venv python3-pip sqlite3 git
sudo mkdir -p /opt/maru /var/lib/maru
sudo chown -R "$USER":"$USER" /opt/maru /var/lib/maru
# git clone <협업 레포 URL> /opt/maru  # 실제 협업 URL은 팀원이 제공
cd /opt/maru/backend
python3 -m venv .venv
source .venv/bin/activate
# 저장소에 있는 정확한 버전 고정 파일을 사용 (requirements.lock은 없음)
python -m pip install -r requirements.txt
export MARU_DATABASE_URL=sqlite:////var/lib/maru/maru.db
alembic upgrade head
```

**Node 런타임은 프론트를 EC2에서 빌드할 때만 필요.** 로컬/CI `npm ci && npm run build` 후 `frontend/dist`를 EC2로 전송해도 됨. npm 실행 결과로 생성한 lockfile은 Git에 포함. `uvicorn --workers 1`이 WebSocket hub의 전제.

## 4. systemd 예시(서비스 계정/경로는 실제 환경에 맞춤)

**Day 9~10 배포에는 저장소의 `infra/systemd/maru-api.service`,
`infra/nginx/maru.conf`, `infra/maru.env.example`을 우선 사용한다.**
서비스 정의를 문서에 중복 복사하지 않고 저장소 템플릿 한 곳에서 관리한다.
새 템플릿의 서비스 계정은 `maru`, DB는 `/var/lib/maru/maru.db`, 로그는
`/var/log/maru/api.log`다. 원문 URL을 기록하는 Uvicorn/Nginx access log는
끄고 기존 API의 allow-list JSON 요청 로그를 사용한다. worker는 이미 코드가
있더라도 Day 11 이후 범위이므로 Day 9~10에 활성화하지 않는다.

코드를 `/opt/maru`에 준비한 뒤, **EC2의 실제 OS·Python·역할 권한을 확인한 경우에만**:

```bash
id maru || sudo useradd --system --user-group --home-dir /var/lib/maru --shell /usr/sbin/nologin maru
sudo install -d -o maru -g maru -m 0750 /var/lib/maru /var/log/maru
sudo install -d -o root -g root -m 0700 /etc/maru
sudo install -o root -g root -m 0600 /opt/maru/infra/maru.env.example /etc/maru/maru.env
sudoedit /etc/maru/maru.env
# bucket/region의 REPLACE 값을 실제 값으로 치환. AWS 키를 이 파일에 저장하지 않는다.
# 코드/venv/static dist는 maru/www-data가 읽고 상위 디렉터리를 통과할 수 있어야 한다.
sudo bash -c 'set -a; . /etc/maru/maru.env; set +a; cd /opt/maru/backend; exec runuser -u maru --preserve-environment -- .venv/bin/alembic upgrade head'
sudo install -m 0644 /opt/maru/infra/systemd/maru-api.service /etc/systemd/system/maru-api.service
sudo systemctl daemon-reload
sudo systemctl enable --now maru-api
sudo systemctl status maru-api --no-pager
curl --fail http://127.0.0.1:8000/api/healthz
```

서비스 시작 전 환경 파일 값·DB 권한·실제 인스턴스 프로필을 확인한다.

### Day 12: 별도 simulation worker 준비 및 검증

`infra/systemd/maru-worker.service`는 기존 API와 같은 사용자·venv·환경 파일·DB를 사용한다.
API 프로세스와 별개로 `app.simulation.worker`를 실행하며 작업을 직렬 처리한다.
`flock`으로 서비스/수동 실행 간 중복 worker를 막는다. 같은 lockfile을 사용하지 않는
직접 `python -m app.simulation.worker` 실행은 보호되지 않으므로 EC2에서는 사용하지 않는다.
별도 API/worker 모두 같은 `/var/lib/maru/maru.db`를 가리키는지 확인한다.

**다음 명령은 EC2에서 수행할 향후 절차다. 템플릿 추가나 로컬 테스트만으로 배포 완료가 아니다.**
기존 서버는 Git checkout이 아닌 archive 배포이므로 `git pull`하지 않는다.
검증된 브랜치의 backend/infra 파일을 별도로 전달하고, 기존 DB·환경 파일은 덮어쓰지 않는다.
이번 Day 12 변경 자체는 worker 서비스 템플릿이며 계산 엔진/worker 제품 코드는 불변이다.

```bash
test -x /usr/bin/flock
test -x /opt/maru/backend/.venv/bin/python
sudo install -m 0644 /opt/maru/infra/systemd/maru-worker.service /etc/systemd/system/maru-worker.service
sudo systemd-analyze verify /etc/systemd/system/maru-worker.service
sudo systemctl daemon-reload
sudo systemctl enable --now maru-worker
sudo systemctl status maru-worker --no-pager -l
sudo journalctl -u maru-worker -n 30 --no-pager
```

검증 순서:

1. worker 설치 전, 검증용 전시의 작품 구성이 같은 A/B 시안으로
   `POST /api/simulations/compare`를 요청해 202/queued를 확인한다.
   로그인 쿠키와 `X-CSRF-Token`을 사용하며 비밀번호/쿠키를 기록하지 않는다.
2. worker 시작 후 상태를 polling해 completed/progress=1 또는 명시적 failed/errorCode를 확인한다.
   작은 작업은 빨리 끝나므로 running이 polling 화면에 항상 보인다고 요구하지 않는다.
3. `GET /api/simulations/{runId}/results`의 두 시안 ID·engineVersion·지표를 확인하고,
   heatmapUrl/pathUrl의 private S3 presigned URL에서 실제 JSON이 읽히는지 확인한다.
   URL 자체는 로그·공개 결과 문서에 남기지 않는다.
4. 실패 시 DB 상태/오류 코드와 `worker.log`를 확인한다. S3 업로드 중 실패하면
   DB 결과는 rollback되지만 이미 올라간 일부 object는 남을 수 있다.
   실패 run의 `simulations/{runId}/` 잔여 object 정리는 실제 목록 확인 후 별도로 수행한다.
5. 100명×2시안×10회 실측은 `PYTHONPATH=. .venv/bin/python tools/benchmark_simulation.py`
   (작업 디렉터리 `/opt/maru/backend`)로 계산 엔진의 EC2 처리 시간을 기록한다.
   이 benchmark는 실제 queue/S3 왕복 전체 시간과 다르므로 혼동하지 않는다.
   사용한 SHA·EC2 종류·vCPU/메모리·반복 횟수·실패 수를 함께 기록한다.
6. 재시작 후 서비스/DB를 다시 확인한다. 중단 복구 시험은 검증용 작업에만 수행한다.
   worker 시작 시 남아 있는 running 작업은 WORKER_INTERRUPTED로 실패 처리되며 자동 재계산되지 않는다.
   systemd Stop은 계산 중 작업을 종료할 수 있으므로 실제 사용자 작업 중에는 함부로 restart하지 않는다.

`flock` exit 75는 같은 lockfile을 다른 프로세스가 점유한 경우다.
그 경우 unit은 재시작을 반복하지 않는다. 먼저 기존 worker PID/서비스를 확인하고
중복 worker를 정리한 뒤 서비스 시작 여부를 결정한다. lockfile을 삭제해 우회하지 않는다.

실제 EC2 실행·S3 읽기·처리 시간·중지 후 재기동 확인 전에는 AT-14/15의 AWS 완료로 표시하지 않는다.
코드 변경/재배포 시 기존 환경 파일을 템플릿으로 덮어쓰지 않는다.

## 5. Nginx 프록시(로컬 origin)

Day 9~10에는 `infra/nginx/maru.conf`를 설치한다. 이 파일은 승인된 **HTTPS edge 전용**
loopback origin이며 외부 HTTP 서비스나 인증 origin으로 사용하지 않는다.
`Host $http_host`로 포트까지 보존해 WebSocket Origin 검사를 맞추고,
forwarded Host/proto/for를 덮어쓴다. 외부 TLS는 이 설정만으로 생성되지 않는다.

```bash
sudo install -m 0644 /opt/maru/infra/nginx/maru.conf /etc/nginx/sites-available/maru
sudo ln -s /etc/nginx/sites-available/maru /etc/nginx/sites-enabled/maru
# 이미 링크가 있으면 중복 생성하지 않는다. 기존 서비스와 listen 충돌 여부 확인.
sudo nginx -t
sudo systemctl reload nginx
curl --fail http://127.0.0.1:8080/api/healthz
```

Nginx 기본 사이트가 외부 80을 listen하는지도 확인해 불필요한 공개 리스너를
정리한다. SG에는 8000/8080을 개방하지 않는다. loopback health 검사에는
로그인 정보를 보내지 않는다. 실제 HTTPS 주소 확정 전에는 로그인·가입하지 않는다.



- `cloudflared`로부터 실제 HTTPS가 forwarded header에 전달되는지 **브라우저 devtools·FastAPI 요청 로그(민감 정보 제외)로 확인**해야 함. 로그인 세션의 Secure 쿠키가 잘 설정되는지 반드시 확인. origin→FastAPI로 `http`가 전달되는 것만을 이유로 보안 쿠키를 끄지 말 것.
- `nginx -t` 확인 후 reload. `curl http://127.0.0.1:8080/api/healthz` 성공해야 Tunnel 연결 진행.
- 외부 TLS endpoint가 필요하지만 도메인이 없으면 **테스트용** `cloudflared tunnel --url http://127.0.0.1:8080` 사용 검토. 생성된 `trycloudflare.com` 주소는 임시이며 변경됨. 학과/수업의 외부 터널 사용 정책 확인. 실행 중 주소와 종료 명령 기록.

## 6. S3 검증(버킷 private 확인)

브라우저 업로드용 CORS JSON 예시는 `infra/s3/cors.example.json`이다.
`AllowedOrigins`를 실제 HTTPS origin(경로·끝 슬래시 제외)으로 치환한 뒤
S3 해당 버킷 → Permissions → CORS에서 설정한다. Quick Tunnel 주소가
바뀌면 origin도 다시 맞춘다. CORS는 S3 접근 권한이나 public 허용을 대체하지
않으며 Block Public Access 네 항목을 유지한다.

1. bucket Block Public Access 및 SSE-S3 기본 암호화 확인.
2. EC2의 앱 계정이 **버킷 특정 prefix만** 접근 가능한지(최소 권한이 불가능한 제한된 LabRole이면 제약 보고) 확인.
3. upload ticket 발급 → 브라우저 PUT → complete HeadObject+magic → 작품 등록 → scene 조회 → presigned GET로 이미지/GLB 로드.
4. 오류 코드(403 Forbidden, SignatureDoesNotMatch, CORS, ExpiredToken) 별도 기록. **Learner Lab 세션 재시작 시 자격 증명이 변경/만료될 수 있음**.
5. S3 프리사인 URL은 일정 시간 재사용 가능하므로 URL을 대외적으로 로그에 공유하지 말 것. 주소 접근 권한은 현재 URL 수명 동안 유지될 수 있다.

## 7. CloudWatch

- 기본 EC2 CPUUtilization/네트워크 지표를 콘솔에서 확인. 애플리케이션 로그를 CloudWatch Agent로 전송하려면 instance role에 에이전트 요구 권한이 있는지 체크(예: `CloudWatchAgentServerPolicy` 권한 포함 여부). **IAM 권한이 없으면 임의로 만들어 우회하지 않는다.**
- 로그/메트릭 이름: `/maru/api`, `/maru/worker` (허용되는 경우), requestId·runId·errorCode만 남기고 비밀번호/세션/초대/방문 token·S3 URL은 마스킹. Agent 미지원 시 `journalctl` 및 EC2 기본 CloudWatch 지표만 실제 사용으로 보고.

저장소의 `infra/cloudwatch/amazon-cloudwatch-agent.json`은 `/var/log/maru/api.log`,
`/var/log/maru/worker.log`와 호스트 CPU·메모리·디스크 지표를 수집하도록 준비한 설정이다.
앱 로그는 JSON allow-list 형식이며 requestId, runId, errorCode, statusCode만 담는다.
실행 시 다음처럼 로그 경로를 만들고 서비스 환경에 설정한다:

```bash
sudo install -d -o ubuntu -g ubuntu -m 0750 /var/log/maru
# /etc/maru/maru.env에 MARU_LOG_DIR=/var/log/maru 추가 (파일 권한 600 유지)
```

CloudWatch Agent 패키지를 설치한 뒤 실제 AWS LabRole 권한을 확인하고 설정을 적용한다.
권한이 없으면 IAM policy를 만들거나 임의로 확장하지 말고 journalctl 로그와 EC2 기본 지표를 사용한다.
이 설정 파일은 권한/수집을 증명하지 않으며 실제 로그 그룹 생성과 PutLogEvents 성공은 콘솔에서 확인해 기록한다.

### 승인 요청 보고서의 외부 AI 설정 (ADR-0011, 선택)

설정하지 않으면 외부 호출 없이 서버 규칙으로 만든 기본 요약만 쓴다. 켜려면 `/etc/maru/maru.env`(권한 600)에 추가하고
`sudo systemctl restart maru-worker`로 worker만 다시 시작한다. 키는 Google AI Studio에서 사용자가 직접 발급하고,
저장소·채팅·로그에 남기지 않는다.

```bash
MARU_REPORT_PROVIDER=gemini          # 기본 none
MARU_REPORT_MODEL=gemini-3.5-flash-lite # 2026-12-19 실제 호출 확인. gemini-flash-latest는 503(과부하)이 잦았다
MARU_REPORT_API_KEY=...               # 여기에만 둔다
```

- EC2에서 `generativelanguage.googleapis.com:443` 아웃바운드가 필요하다. 호출은 worker만 한다.
- 실패·한도 초과(429)·시간 초과(20초)는 worker 로그에 `final_report_ai_fallback`과 오류 코드만 남고 보고서는 기본 요약으로 완료된다.
- 끄려면 `MARU_REPORT_PROVIDER=none`으로 바꾸고 worker를 다시 시작한다.
- 무료 등급은 보낸 내용이 서비스 개선에 쓰일 수 있다. 켜기 전에 현재 Gemini API 약관과 AI Studio 한도 화면을 확인한다.

## 8. 랩 정지/재개

정지 전:

```bash
sudo systemctl stop maru-worker maru-api
sudo mkdir -p /var/lib/maru/backups
sqlite3 /var/lib/maru/maru.db ".backup '/var/lib/maru/backups/maru-last.db'"
# S3에 백업 저장은 boto3와 LabRole 권한 성공 시에만 실행
```

- [ ] `SELECT COUNT(*)` 기준 users/exhibitions/layouts/placements 기록
- [ ] S3 오브젝트 수/결과/도면/GLB 참조 확인
- [ ] EC2 Stop, 임시 Tunnel 프로세스 종료, AWS 잔여 credits 확인

재개 후:

- [ ] Lab 다시 시작 → EC2 Start → public IP 변화 확인(주소 하드코딩 없음)
- [ ] `sudo systemctl restart maru-api maru-worker`; `systemctl status` / `/api/healthz` 확인
- [ ] 임시 HTTPS 재발급(이전 URL 만료), 2기기 Auth/WS/GLB 테스트
- [ ] S3 자격증명/Role 접근 재확인, CloudWatch 비용/권한 재확인
- [ ] 오래된 simulation `running` 작업은 `failed:WORKER_INTERRUPTED`로 안전 정리

## 9. 장애 복구 수용 테스트

1. EC2 인스턴스를 중지하고 DB 복사본을 별도 위치 보관.
2. 테스트 DB를 복구(테스트/시연 전에 원본 보관), migration 적용 여부 검증.
3. 사용자·권한·시안·벽·작품 배치·S3 파일을 다시 조회.
4. `AT-19` 기록에 백업 시각·대상·복구 후 row count·실패/성공 상태 첨부.

## 출처

- 강의자료: `2026-2 클라우드컴퓨팅 03. AWS Learner Lab 가입.pdf` 11~15쪽($50, 4시간 세션)
- AWS Academy: https://aws.amazon.com/training/awsacademy/
- S3 presigned: https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html
- CloudWatch Agent 필수 권한: https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/prerequisites.html
- Quick Tunnels(개발·테스트 전용): https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/


## 로컬 복구 증거와 배포 시작 시점

`backend/tests/test_storage.py`는 운영 DB에 접근하지 않고 임시 SQLite DB에서
fresh `upgrade head`, 단일 migration head, WAL, CSRF hash column, 데이터 snapshot backup/restore,
전체 table row 비교와 foreign-key/integrity 검사를 수행한다. 빈 별도 DB의 downgrade/재upgrade도 검사한다.
실제 Lab 중지/재개·S3 재조회 AT-19는 이 로컬 테스트와 별도다.

사용자는 Day 9~10 실제 배포 진행을 요청했다. 현재는 아래 단계의 실제 확인을
진행하는 시점이며, 이 문서나 템플릿의 존재만으로 배포 완료 처리하지 않는다.
사용자가 콘솔에서 한 단계씩 진행하고 결과를 공유하면 다음 단계로 이어간다:
1. 수업 AWS Academy Learner Lab에 접속해 Lab 시작, 남은 credits·session·허용 region/서비스 확인.
2. EC2/S3/기존 LabRole 권한과 가용 인스턴스/스토리지를 먼저 확인; 허용 여부 추정 금지.
3. 확인한 콘솔 기준으로 private S3(Block Public Access 전부 유지), 실제 HTTPS origin CORS,
   EC2 instance profile·SSH 현재 IP·비공개 8000, 환경 파일 권한을 단계별 설정.
4. API/worker/migration/HTTPS·WSS·브라우저 두 기기·S3/CloudWatch·중지/복구를 실제 증거로 검증.

각 단계에서 필요한 사이트, 화면 메뉴 순서, 입력값, 성공 확인법, 오류별 확인 사항을 담당자가 제공한다.
권한 거절 시 API·서비스·정확한 오류를 기록하고 IAM 확장/키 생성을 임의로 시도하지 않는다.
실제 콘솔 화면과 권한이 확인되지 않은 현재 상태에서 메뉴나 서비스 사용 가능을 확정하지 않는다.

## Day 13~15 EC2 세션 절차 (한 번의 Lab 세션에서 처리)

준비 상태(2026-11-29): `feature/b-day13-integration` 기준. EC2 배포본(`0813cf4`) 대비 **requirements·migration·systemd·nginx 변경 없음**
→ pip/Alembic 불필요, 코드 파일 교체와 `maru-api`+`maru-worker` 재시작만 필요(엔진이 바뀌어 worker도 재시작).
검증 도구: `backend/tools/verify_recovery.py`(AT-19), `backend/tools/verify_cloudwatch.py`(M15), 기존 `verify_ec2_floorplan.py`.

1. **접속**: 사용자가 Lab 시작·EC2 Start 후 public IP 전달. timeout이면 `maru-sg` SSH(22) 기존 규칙 소스를 현재 IP/32로 수정.
   기존 HostKeyAlias로 호스트 키 검증(키 불일치 시 중단).
2. **배포**(Day 12 통합 배포와 같은 방식):
   - 서버 파일 해시와 대상 커밋 비교 → 바뀐 파일 목록 확정.
   - `verify_recovery.py snapshot --db /var/lib/maru/maru.db --out /var/lib/maru/backups/pre-<tag>`(maru 계정) 으로 사전 백업.
   - 큐에 queued/running 작업이 없는지 확인. Mac에서 tar 생성 시 `COPYFILE_DISABLE=1`로 `._*` 메타데이터 제외.
   - 교체 전 파일을 `/opt/maru/.rollback/<TS>/`로 보관 → 교체 → `systemctl restart maru-api maru-worker` → health 200,
     기존 row 수 불변, 서버 파일 해시 = 커밋 → `/opt/maru/deployment-manifest-<tag>.json` 기록.
3. **CloudWatch(M15)**:
   ```bash
   cd /tmp && wget -q https://amazoncloudwatch-agent.s3.amazonaws.com/ubuntu/amd64/latest/amazon-cloudwatch-agent.deb
   sudo dpkg -i amazon-cloudwatch-agent.deb   # 설치 버전 기록
   sudo /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -s \
     -c file:/opt/maru/infra/cloudwatch/amazon-cloudwatch-agent.json
   sudo tail -n 50 /opt/aws/amazon-cloudwatch-agent/logs/amazon-cloudwatch-agent.log   # AccessDenied 여부
   # health 요청 몇 번으로 api.log 생성 후 수 분 대기
   sudo bash -c 'set -a; . /etc/maru/maru.env; set +a; cd /opt/maru/backend; runuser -u maru --preserve-environment -- .venv/bin/python tools/verify_cloudwatch.py'
   ```
   `verified:false` + 오류 코드면 권한 부족으로 기록하고 IAM 확장은 하지 않는다. 그 경우 journalctl·`/var/log/maru/*.log`와 EC2 기본 지표만 실제 사용으로 보고.
4. **AT-19 중지→재가동→복구**:
   - `systemctl stop maru-worker maru-api` → `verify_recovery.py snapshot --out /var/lib/maru/at19` (manifest 경로 기록) → 서비스 다시 start 불필요.
   - 사용자: 콘솔에서 EC2 **Stop → Start** (Terminate 금지). 새 IP 전달.
   - 재접속 후 서비스 자동 기동 확인 → `verify_recovery.py verify --db /var/lib/maru/maru.db --manifest <경로> --s3`
     (운영 DB = 스냅샷, 백업 복원본 = 스냅샷 + integrity ok + Alembic head, 참조 S3 객체 HEAD 전부 성공) → `pass:true`.
   - API로 전시/권한/벽/시안 재조회와 private S3 read-url 1건 확인.
5. **AT-20 재시험**: 터널을 켜고 S3 CORS origin을 새 주소로 교체. 맥북·갤럭시북에서 **서로 다른 계정**, owner가 edit 초대 → 수락 →
   같은 작품 잠금/preview/저장 반영/동시 잡기. DB의 members/invitations 사용 기록과 세션으로 대조해 기록.
6. **정리**: 터널 종료 → 사용자 EC2 Stop → End Lab. 결과 문서 커밋.
