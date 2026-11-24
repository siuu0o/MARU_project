# Day 9~10 B 배포 진행 기록

기준: `feature/b-day8-integration` @ `bb0f5041fe7fc86474910fed66a418ba86954357`.
작업: `feature/b-day9-deployment`, 별도 `/private/tmp/maru-day9-deployment` worktree.

**상태: EC2·S3 생성 및 기본 연결 확인, 앱 배포·HTTPS·외부 두 기기 검증은 미완료.** 계획서 일정표의 B 범위는
EC2 배포·TLS 검증·권한/로깅이며, 완료 게이트는 EC2 외부 두 기기의 업로드·인증·WS다.
사용자는 콘솔 작업을 한 단계씩 직접 수행한다. 실제 성공 증거 전에는 완료 체크하지 않는다.

## 재사용한 기존 구현·증거

- owner/edit/view, 초대·CSRF·공개 잠금, S3 업로드·비공개 URL, WS 서버는 이미 구현돼 있다.
- `backend/app/logging_config.py`의 allow-list JSON formatter와 requestId 로깅도 이미 구현됐다.
- `docs/test-results/day8-final-integration/backend.txt`의 134 passed / 2 xfailed 및
  `backend-operations.json`의 47 operation 실행 증거를 재사용한다. 서버 제품 소스가 같아
  전체 backend/인증·작품·협업 E2E를 다시 실행하지 않았다.
- 권한: `test_every_protected_operation_rejects_missing_session`,
  `test_artwork_patch_delete_across_layouts_permissions_and_public_lock` 등의 기존 회귀와
  `docs/DAY8_WS_COLLABORATION_RESULTS.md`의 실제 계정별 권한·lock 검증.
- 로깅: `test_cloudwatch_formatter_uses_allowlisted_fields_only`와 기존 전체 테스트 증거.
- 최신 preview 제품 수정·Mac 교차 E2E 1개/typecheck/build는 Day 8 종료 검증을 재사용한다.
- 기존 CloudWatch 설정은 보존한다. 실제 CloudWatch 허용 여부·수집 성공은 확인하지 않았다.
- Day 11 이후 OpenCV·A*·worker·관람·내보내기·백업 기능을 새로 개발하거나 기동하지 않는다.

## 이번 준비 변경과 로컬 확인

| 파일 | 목적 / 실제 확인 범위 |
|---|---|
| `infra/systemd/maru-api.service` | 전용 maru 계정, loopback:8000, workers=1, persistent DB/log, root 환경 파일, access log 제외. INI parsing만 통과, Linux systemd 기동 미검증 |
| `infra/nginx/maru.conf` | loopback:8080, SPA·REST·WS 프록시, Host 포트 보존, forwarded 값 덮어쓰기, query token 접근 로그 제외. 코드 리뷰만 수행, `nginx -t` 미실행 |
| `infra/maru.env.example` | Secure cookie=true, `/var/lib/maru/maru.db`, 실제 region/private bucket 치환, AWS 키 미포함 |
| `infra/s3/cors.example.json` | 실제 HTTPS origin 전용 PUT/GET/HEAD 템플릿. JSON syntax 확인, 실제 S3 적용 미검증 |
| `docs/AWS_RUNBOOK.md` | 실제 파일을 사용하는 설치·기동·Nginx·CORS 절차와 Day 9 범위 표시 |

Mac에 Nginx/systemd가 없고 기존 Docker 엔진도 미기동이라 Linux 기동 검증을 대체했다고
표시하지 않는다. CORS JSON, systemd INI parsing 및 `git diff --check`만 확인했다.
AWS CLI/연결된 AWS 도구는 준비되지 않았고 브라우저를 통한 콘솔 접근도 승인되지 않았다.
따라서 AWS 작업은 사용자 콘솔 결과를 바탕으로 이어간다. 실패한 AWS API는 아직 없다.

Nginx 템플릿은 **실제 HTTPS edge 뒤에서만** 사용한다. 자체 TLS 인증서를 생성하지 않는다.
`X-Forwarded-Proto=https`를 고정하므로 외부 HTTP origin으로 인증에 사용하면 안 된다.
실제 HTTPS endpoint에서 Secure/HttpOnly/SameSite 쿠키·WSS와 실제 S3 CORS를 확인해야 한다.

## 사용자 확인·현재 다음 단계

사용자 제공: 총 예산 $50, 사용 $0.40, 잔여 약 $49.60, 세션 제한 4시간.
기존 EC2 인스턴스와 S3 버킷은 없다고 확인했다. 이후 리전은 `us-east-1`로 확인됐다. 아래 재개 기록이 현재 상태다.
이 값은 사용자 보고이며 AWS API 실측이나 비용 보장으로 간주하지 않는다.

지금 수행할 1단계:

1. AWS Academy의 해당 Learner Lab에서 Start Lab.
2. AWS 상태가 준비되면 AWS 콘솔 열기.
3. 우측 상단 리전 이름/코드와 남은 Lab 시간을 알려준다. 아직 EC2/S3를 생성하지 않는다.

리전 확인 후, 실제 허용 AMI/인스턴스 유형·기존 LabRole/instance profile·보안 그룹·private
S3·HTTPS 방법을 그 콘솔 상태에 맞춰 한 단계씩 안내한다. 역할/서비스를 사용 가능하다고
미리 단정하거나 IAM 권한 확장을 요구하지 않는다. 비밀키·세션 토큰·pem 내용은 채팅에 보내지 않는다.

## 완료 게이트 — 현재 전부 실측 대기

- [ ] 실제 EC2/AMI/instance type/EBS/SG·기존 role 권한 확인 및 생성
- [ ] 실제 private S3·Block Public Access·암호화·정확한 HTTPS CORS
- [ ] API·migration·정적 dist 배치, `nginx -t`, systemd 기동·DB 영속 경로 확인
- [ ] 승인된 HTTPS endpoint, Secure 쿠키, WSS, 비공개 포트 확인
- [ ] 실제 S3 PNG/GLB upload→complete→read, 잘못된 파일 거부 (AT-12)
- [ ] 외부 서로 다른 기기 두 대에서 인증·초대·잠금·preview/commit·재접속 (AT-20)
- [ ] EC2 재시작 후 기동·동일 데이터 확인, API JSON 로그에서 토큰/URL 미노출 확인

기존 422 응답 계약 공백 2건은 Day 9 배포 완료와 별도로 남아 있다. 공통 계약과 A 코드,
원본 미커밋 파일은 변경하지 않는다. `develop/main`이나 Day 8 통합 브랜치에 이 배포 준비를
임의 병합하지 않는다. 실제 게이트가 남았으므로 Day 9~10 전체 완료로 보고하지 않는다.

참고: [AWS S3 CORS](https://docs.aws.amazon.com/AmazonS3/latest/userguide/enabling-cors-examples.html),
[S3 Block Public Access](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html),
[Cloudflare Quick Tunnel 제약](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).
Quick Tunnel은 수업 정책이 허용할 때만 개발/시연용으로 검토하며 실제 허용 여부는 미확인이다.


## 2026-11-21 중단·재개 인수인계 — 여기부터 읽기

사용자가 사용량을 고려해 다음 세션에서 이어가기로 했다. 다음 항목은 콘솔/터미널
스크린샷 또는 사용자의 명시적 성공 보고로 확인했으며, 자동 AWS 전체 감사 결과는 아니다.

### 실제 확인된 진행

- 리전: 미국 버지니아 북부 `us-east-1`.
- EC2: `maru-server`, `i-0feb6a880d3e8c1e7`, Ubuntu 24.04 amd64, t3.small 1대.
  EBS 20GiB gp3/3000 IOPS/125 처리량, 기본 aws/ebs 암호화 설정 완료 보고.
  SG `maru-sg`: SSH 22/현재 관리자 IP만. 80/443/8000/8080 인바운드 미개방 안내.
- 기존 `LabInstanceProfile` 선택, STS 결과 `assumed-role/LabRole/i-0feb6a880d3e8c1e7` 확인.
- 당시 DNS `ec2-52-201-229-193.compute-1.amazonaws.com`, private IP `172.31.16.18`.
  Stop/Start 후 public IP/DNS가 바뀔 수 있으므로 재개 시 콘솔에서 다시 확인한다.
- Mac SSH 접속 성공. AWS 시스템 로그의 ED25519 지문과 Mac known_hosts 공개키 지문을
  직접 대조해 일치 확인. 지문 끝부분은 `FtXEFl+p/EKs`(소문자 l)이다.
- 패키지: Python3.12.3, nginx1.24.0, git2.43.0, sqlite3.45.1 확인.
- EC2 git clone은 GitHub 인증 요구로 중단했다. GitHub 토큰·저장소 공개 전환을 하지 않았다.
- 대신 Mac에서 확정 커밋 `ff91c95a979f71dd91d9a500cd85b3fa6a72a7ae`의
  backend/contracts/fixtures/infra와 기존 검증 frontend/dist를 패키징해 scp로 전달했다.
  `/opt/maru`에 압축 해제 후 backend, contracts, fixtures, frontend, infra,
  deployment-manifest.json 확인. EC2 복사본은 Git clone이 아니므로 git pull로 갱신하지 않는다.
- Mac 패키지 `/private/tmp/maru-day9-ff91c95.tar.gz`, SHA256
  `0c8146bc54d661c51cd44c23007fc127f44f98603475171b164593cec86acf17`.
  frontend 빌드 기준 bb0f5041, 배포 브랜치와 frontend 소스 동일 확인.
- SSH 키는 Mac MARU 상위 폴더의 `Maru-key.pem`에 있다. Downloads가 아니다.
  키 내용은 읽거나 전송하지 않았으며 패키지에 포함하지 않았다.
- `/opt/maru/backend/.venv` 생성·requirements.txt 설치 완료 보고.
  `pip check`와 `from app.main import app` 확인 성공 보고. 전체 테스트는 재실행하지 않았다.
- S3: `maru-ialim-assets-20261121`, 범용/글로벌 네임스페이스/us-east-1.
  생성 설정: ACL 비활성화, 모든 퍼블릭 액세스 차단, 버전 관리 비활성화,
  SSE-S3, 버킷 키 비활성화. CORS는 아직 설정하지 않았다.
- EC2 boto3로 head_bucket 성공. 임의 UUID 이름의 작은 테스트 객체로 PUT/HEAD/GET/DELETE
  모두 OK, HEAD의 AES256 및 다운로드 내용 일치 확인 성공 보고. 테스트 파일은 삭제했다.
  이는 SDK 권한 확인이며 실제 앱 presigned 업로드·PNG/GLB·브라우저 검증은 아니다.
- Linux 서비스 사용자/그룹 `maru` 생성 완료 보고.
  `/var/lib/maru`, `/var/log/maru`를 maru:maru/0750으로 생성 완료 보고.
- `/etc/maru` root:root/0700, `/etc/maru/maru.env` root:root/0600으로 템플릿 복사·치환 완료.
  사용자가 출력으로 확인한 값:
  `MARU_DATABASE_URL=sqlite:////var/lib/maru/maru.db`, `MARU_COOKIE_SECURE=true`,
  `MARU_S3_BUCKET=maru-ialim-assets-20261121`, `AWS_REGION=us-east-1`.
  템플릿의 로그 경로는 `/var/log/maru`, 키는 없고 instance profile을 사용한다.

### 정확한 중단 지점

아래 migration 명령을 안내했으나 **실행 여부/결과를 아직 받지 못했다.**
다음 세션에서는 사용자에게 먼저 확인하고, 이미 적용됐다면 다시 준비 과정을 반복하지 않는다.

```bash
sudo bash -c 'set -a; . /etc/maru/maru.env; set +a; cd /opt/maru/backend; exec runuser -u maru --preserve-environment -- .venv/bin/alembic upgrade head'
```

### 다음 순서

1. Learner Lab 시작·크레딧/남은 시간 확인, 기존 EC2 Start. 새 EC2/S3를 중복 생성하지 않는다.
2. 실제 public IP/DNS와 SSH My IP 규칙을 확인해 재접속. venv는
   `cd /opt/maru/backend` 후 `source .venv/bin/activate`로 다시 활성화한다.
3. migration 실행 여부·alembic revision·DB 소유권 확인 후 미적용분만 적용.
4. 기존 infra 템플릿으로 API systemd 설치·시작 및 loopback health 검사.
5. Nginx 템플릿 설치·기본 외부 리스너 점검·`nginx -t`·loopback health 검사.
6. 수업에서 허용하는 HTTPS 방식 확인 후 적용. Quick Tunnel 정책/접속 가능 여부 미확인.
   임의로 SG를 전체 공개하거나 Secure 쿠키를 끄지 않는다.
7. 실제 HTTPS origin으로 S3 CORS 설정, 실제 앱 PNG/GLB upload/complete/read와 인증/WSS,
   외부 서로 다른 두 기기 검증·재시작 후 영속성과 로그 확인.
8. 실제 증거만 Day9~10 완료 게이트에 기록. Day11 이후 작업은 시작하지 않는다.

현 시점에 systemd 앱 서비스·custom nginx 설정·HTTPS·CORS·외부 두 기기 검증은 미완료다.
중단 안내는 SSH exit → 콘솔 EC2 **중지(Stop)** → 상태 stopped 확인 → End Lab 순서다.
**실제 중지/End Lab 완료 여부는 아직 확인하지 않았다.** 종료(Terminate)/버킷 삭제를 하지 않는다.
보관된 EBS/S3 비용 및 재개 시 크레딧을 확인한다. 원본 미커밋 작업·develop/main은 보존한다.


## 2026-11-24 재개 — EC2 내부 앱 연결 확인

- 사용자 보고: Lab 재시작, 당시 남은 세션 약 3시간 56분. 정확한 재개 후 잔여 비용 미수집.
- 기존 인스턴스가 running으로 표시됐으나 이전 Stop 실패/자동 Start 여부는 확인하지 않았다.
  중복 인스턴스를 생성하지 않았다. 새 public IPv4는 `54.163.54.45`.
- SSH timeout 후 기존 maru-sg의 SSH22 소스를 현재 My IP/32로 갱신했고 접속 성공.
  80/443/8000/8080 규칙을 추가하지 않았다. ED25519 지문은 이전 서버와 정확히 일치.
- `/var/lib/maru/maru.db`가 없음을 실제 ls 출력으로 확인하고, 저장된 환경 파일과
  maru 계정으로 Alembic upgrade head 실행. 사용자 migration 로그에
  `dd19c4f6d7d5 -> 949928de1d74`가 포함됐고, current 조회 후 완료 응답을 받았다.
  current 전체 revision 출력은 미수집이다. 이후 실제 API DB health가 성공했다.
- 준비한 maru-api systemd unit 설치, daemon-reload, enable --now 실행 완료.
  사용자 상태 출력: active(running), enabled, application startup complete,
  Uvicorn loopback 127.0.0.1:8000. 역할/환경 파일 및 DB/log 경로는 기존 템플릿을 사용.
- `curl http://127.0.0.1:8000/api/healthz` -> 실제 `{"status":"ok","version":"3.0.0"}`.
- infra/nginx/maru.conf 설치, sites-enabled/maru 링크 활성화, Ubuntu 기본 사이트의
  enabled 링크만 해제. nginx -t successful 확인 후 reload 실행 완료.
- `curl http://127.0.0.1:8080/api/healthz` -> 실제 동일 health JSON.
- `curl --head http://127.0.0.1:8080/` -> HTTP200 / text/html / Content-Length385.
  Nginx→React 파일과 Nginx→FastAPI→DB의 내부 연결 확인이다. 외부 TLS/인증/WSS 성공은 아니다.
- 새 실제 AWS 환경 확인에 기존 전체 backend/E2E를 반복하지 않고 위 배포 점검만 수행했다.
- Cloudflare 등 외부 터널에 관해 사용자는 ‘별도 안내를 받지 못했음’이라고 답변했다.
  학교 허용 확인 완료로 기록하지 않는다. 계획서의 임시 HTTPS는 외부 서비스 경유임을 명시한다.
  현재 외부 HTTPS·S3 CORS·실제 앱 파일 upload/complete/read·외부 두 기기 검증은 미완료다.
- 다음은 공식 cloudflared 설치부터다. 아직 설치 결과나 tunnel 실행/주소를 받지 못했다.


### AWS 내 HTTPS 대안 확인: CloudFront 목록 권한 거절

사용자가 AWS만으로 HTTPS를 구성할 수 있는지 문의해 CloudFront 콘솔을 확인했다.
사용자가 제공한 실제 오류 화면(2026-11-24):

- 요청 역할: 현재 Learner Lab 콘솔의 assumed-role/voclabs (원문 계정/세션 정보는 생략).
- 거절된 action: `cloudfront:ListDistributions`.
- 오류: `is not authorized to perform: cloudfront:ListDistributions because no identity-based policy allows the cloudfront:ListDistributions action`.
- 목록 로드 실패이므로 화면의 ‘배포(0)’를 실제 리소스 부재로 판정하지 않는다.
- 배포 생성은 시도하지 않았다. CreateDistribution 권한·CloudFront 전체 사용 가능 여부는 미검증이다.
- IAM 정책 생성/확장, 다른 역할을 이용한 우회, 보안 그룹 개방을 요구하지 않았다.
- 사용자에게 cloudflared 설치를 진행하지 말라고 안내한 상태이며 설치·터널은 미확인이다.
- 기존 EC2/S3/앱은 유지한다. AWS 내 다른 HTTPS 방식을 결정하기 전에 Learner Lab 안내의
  허용 서비스·수업에서 지정한 HTTPS 방식을 확인한다. CloudFront 권한 거절을
  ‘AWS에서 HTTPS가 불가능하다’는 결론으로 확대하지 않는다.
