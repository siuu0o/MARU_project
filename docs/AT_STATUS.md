# MARU 수용 테스트(AT-01~20) 진행 현황

기준: `feature/b-day13-integration` (2026-11-29 작성, **16~18번은 2026-12-20 갱신**). 최종 검사 결과는 `HANDOFF_TO_CLAUDE.md` §13. 계획서 §14 표 기준. "통과"는 아래 적힌 범위에서만이며,
로컬 실서버(FastAPI+SQLite+브라우저, S3는 loopback 대역)와 EC2 실서버(실제 private S3)를 구분한다.

| AT | 내용 | 서버(B) | 화면/브라우저(A) | EC2 실서버 | 남은 것 |
|---|---|---|---|---|---|
| 01 | 타인 private scene 거부 | ✅ `test_private_exhibition_is_not_disclosed` | ✅ 통합 E2E "view permission … no pre-consent scene" | — | — |
| 02 | 초대 1회/만료/재사용 | ✅ `test_invite_expiry_boundaries`, workflow | ✅ `invite-server.spec` 재사용 거부 | ✅ Day 9~10 사용자 초대 수락 | — |
| 03 | 기본 4벽·문·빈 A시안 | ✅ geometry workflow 테스트 | ✅ auth E2E 생성 | ✅ Day 9~10 | — |
| 04 | 복제 후 A 이동, B 유지 | ✅ | ✅ 통합 E2E 1번, 2D E2E | ✅ Day 12 worker 검증(REST) | — |
| 05 | 벽 작품 2D↔3D 일치, 재로그인 유지 | ✅ | ✅ 통합 E2E 1번(재로그인), 2D→3D→2D, **드래그 정합성 B 검증** | 부분(사용자 Day 9~10) | — |
| 06 | GLB 조각 3D 바닥 배치/2D footprint | ✅ | ✅ 3D 실서버 E2E(GLB raycast, Scene 동일) | 실제 GLB 업로드 미시험 | EC2에서 GLB 1건(선택) |
| 07 | 배치된 벽 이동/삭제 409 | ✅ 모든 시안 참조 검사 | ✅ "wall protection checks every layout" | — | — |
| 08 | 배치 제거 후 벽 수정 성공 | ✅ | ✅ 같은 E2E | — | — |
| 09 | 동시 잠금 한 명만 | ✅ [AT-09](test-results/AT-09.md), 2-connection 경합 | ✅ WS E2E, 3D 잠금 거부 | — | AT-20에서 실기기 |
| 10 | 단절·재연결·stale PUT 409 | ✅ [AT-10](test-results/AT-10.md), **서버측 종료 예외 수정(11/29)** | ✅ WS·3D stale E2E | — | AT-20에서 실기기 |
| 11 | 공개 전시 편집 409, finalLayout 전용 | ✅ | ✅ public lock E2E | — | — |
| 12 | 업로드·complete·재열기, 악성/용량 | ✅ 목적별 MIME·크기·magic | ✅ invalid magic E2E | ✅ Day 12 실제 PNG→S3, 서명 없는 URL 403 | — |
| 13 | 도면 후보→수동 보정→승인 벽만 저장 | ✅ [AT-13](test-results/AT-13.md) | ✅ A 보정 UI E2E | ✅ [실제 S3 분석](test-results/day12-integration-ec2/README.md) | EC2 UI 조작(선택) |
| 14 | seed 재현, 시안 순서 불변 | ✅ [AT-14](test-results/AT-14.md) + 엔진 1.2.0 결정성 테스트 | — | ✅ 1.1.0 Day 12, **1.2.0 [Day 13](test-results/day13-ec2/README.md) 순서 반대 결과 hash 동일** | — |
| 15 | 100×2×10 실측 | ✅ 로컬 1.2.0 2.803초 | ✅ 실제 worker 결과 UI 표시(로컬) | ✅ 1.2.0 t3.small 엔진 8.286초, 왕복 11.41/10.87초 ([Day 13](test-results/day13-ec2/README.md)) | — |
| 16 | 동의 거절 시 기록 없음 | ✅ 동의 없는 scene 거부 | ✅ p1 실서버 E2E "AT16/17: refusal makes no visit…" | — | — |
| 17 | 동의→관람→로그→철회 | ✅ `test_guest_consent_logging_and_revoke`, 관측 단위 정렬 | ✅ p1 실서버 E2E 2건(1인칭 관람·기록·종료·철회, 새로고침 후 동의 유지) | — | 운영 사이트에서 사용자 확인(선택) |
| 18 | B 시안 CSV, finalLayout 불변 | ✅ [AT-18](test-results/AT-18.md) | ✅ p1 실서버 E2E(선택한 B 시안 CSV/JSON 다운로드, 최종 시안 불변) | — | — |
| 19 | 랩 중지→재가동→백업 복구 | ✅ 로컬 [AT-19](test-results/AT-19.md), `verify_recovery.py` | — | ✅ [Day 13](test-results/day13-ec2/README.md) Stop/Start 후 DB·복원본·S3 35개 일치 | — |
| 20 | 외부 두 기기 HTTPS/WSS 협업 | ✅ | ✅ 로컬 2-context E2E | 미완: 11/26 시도는 다른 계정 초대 기록 없음 | **EC2 세션: 맥북+갤럭시북, 다른 계정 초대 후** |

보안: **로그인 429** (ADR-0004) 구현·EC2 터널 경유 확인 — 계정 15분/5회, IP 15분/20회.

추가 운영 항목(M15): **CloudWatch 실제 수집 확인** — `/maru/api`·`/maru/worker` 로그와 MARU/Host 지표 수신, LabRole 권한 거절 없음 ([Day 13](test-results/day13-ec2/README.md)).

P2(ADR-0005/0006) — 서버 PDF·채팅·승인·영상·조명: **EC2 실서버 확인 완료** ([p2-ec2](test-results/p2-ec2/README.md)). 소유권 이양·탈퇴·군중 궤적·조각 부유는 미제공.

## 다음 EC2 세션에서 닫을 것

배포·AT-14/15·CloudWatch·AT-19는 2026-11-29 완료. **남은 것: AT-20** (회의 때 A와 두 기기). 절차는 [AWS_RUNBOOK](AWS_RUNBOOK.md) "Day 13~15 EC2 세션 절차".

## A 화면 후 닫을 것

AT-16, 17, 18 — 요청서 [A_DAY13_15_REQUEST](A_DAY13_15_REQUEST.md).
