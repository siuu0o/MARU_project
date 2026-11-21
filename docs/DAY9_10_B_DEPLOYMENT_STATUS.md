# Day 9~10 B 배포 진행 기록

기준: `feature/b-day8-integration` @ `bb0f5041fe7fc86474910fed66a418ba86954357`.
작업: `feature/b-day9-deployment`, 별도 `/private/tmp/maru-day9-deployment` worktree.

**상태: 로컬 배포 설정 준비, 실제 AWS 배포는 아직 미완료.** 계획서 일정표의 B 범위는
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
기존 EC2 인스턴스와 S3 버킷은 없다고 확인했다. **현재 리전과 활성 Lab 시간은 확인 대기**다.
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
