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

`/etc/systemd/system/maru-api.service`:

```ini
[Unit]
Description=MARU FastAPI
After=network-online.target
Wants=network-online.target
[Service]
User=ubuntu
WorkingDirectory=/opt/maru/backend
EnvironmentFile=/etc/maru/maru.env
ExecStart=/opt/maru/backend/.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips=127.0.0.1
Restart=on-failure
RestartSec=3
[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/maru-worker.service`:

```ini
[Unit]
Description=MARU simulation worker
After=network-online.target
Wants=network-online.target
[Service]
User=ubuntu
WorkingDirectory=/opt/maru/backend
EnvironmentFile=/etc/maru/maru.env
ExecStart=/opt/maru/backend/.venv/bin/python -m app.simulation.worker
Restart=on-failure
RestartSec=3
[Install]
WantedBy=multi-user.target
```

- **유의:** `User=ubuntu`는 해당 OS에 이 사용자가 실제 존재하고 `/opt/maru`, `/var/lib/maru`에 쓸 권한이 있을 때만 적용. 가능하면 전용 `maru` 서비스 사용자 생성. `EnvironmentFile`은 `sudo install -m 600` 등 제한 권한 파일로 배포, **비밀번호/키를 Git에 추가하지 않음**.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now maru-api maru-worker
sudo systemctl status maru-api maru-worker --no-pager
journalctl -u maru-api -n 80 --no-pager
curl -f http://127.0.0.1:8000/api/healthz
```

## 5. Nginx 프록시(로컬 origin)

```nginx
server {
    listen 127.0.0.1:8080;
    server_name _;
    root /opt/maru/frontend/dist;
    index index.html;
    client_max_body_size 16m;

    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        # 이 Nginx는 로컬 터널만 접속 가능하게 제한한 뒤 forwarded proto를 확인
        proxy_set_header X-Forwarded-Proto $http_x_forwarded_proto;
    }
    location /ws/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $http_x_forwarded_proto;
        proxy_read_timeout 75s;
    }
    location / { try_files $uri $uri/ /index.html; }
}
```

- `cloudflared`로부터 실제 HTTPS가 forwarded header에 전달되는지 **브라우저 devtools·FastAPI 요청 로그(민감 정보 제외)로 확인**해야 함. 로그인 세션의 Secure 쿠키가 잘 설정되는지 반드시 확인. origin→FastAPI로 `http`가 전달되는 것만을 이유로 보안 쿠키를 끄지 말 것.
- `nginx -t` 확인 후 reload. `curl http://127.0.0.1:8080/api/healthz` 성공해야 Tunnel 연결 진행.
- 외부 TLS endpoint가 필요하지만 도메인이 없으면 **테스트용** `cloudflared tunnel --url http://127.0.0.1:8080` 사용 검토. 생성된 `trycloudflare.com` 주소는 임시이며 변경됨. 학과/수업의 외부 터널 사용 정책 확인. 실행 중 주소와 종료 명령 기록.

## 6. S3 검증(버킷 private 확인)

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

현재는 배포 준비 단계다. AWS 자원 생성/콘솔 설정을 요구하지 않는다.
사용자가 실제 배포를 승인하면 다음 순서로 화면과 실행 결과를 확인하고 다음 단계로 진행한다:
1. 수업 AWS Academy Learner Lab에 접속해 Lab 시작, 남은 credits·session·허용 region/서비스 확인.
2. EC2/S3/기존 LabRole 권한과 가용 인스턴스/스토리지를 먼저 확인; 허용 여부 추정 금지.
3. 확인한 콘솔 기준으로 private S3(Block Public Access 전부 유지), 실제 HTTPS origin CORS,
   EC2 instance profile·SSH 현재 IP·비공개 8000, 환경 파일 권한을 단계별 설정.
4. API/worker/migration/HTTPS·WSS·브라우저 두 기기·S3/CloudWatch·중지/복구를 실제 증거로 검증.

각 단계에서 필요한 사이트, 화면 메뉴 순서, 입력값, 성공 확인법, 오류별 확인 사항을 담당자가 제공한다.
권한 거절 시 API·서비스·정확한 오류를 기록하고 IAM 확장/키 생성을 임의로 시도하지 않는다.
실제 콘솔 화면과 권한이 확인되지 않은 현재 상태에서 메뉴나 서비스 사용 가능을 확정하지 않는다.
