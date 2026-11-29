# P2 최종 EC2 배포와 실서버 확인 (ADR-0005, ADR-0006)

일시: 2026-11-29 KST (서버 UTC 09:14~09:20), 담당 B. 인스턴스 `i-0feb6a880d3e8c1e7` t3.small. 배포 커밋 `3affacd`
(`feature/b-day13-integration` = A `feature/a-p2-server-ui`, B P2 서버 + A P2 화면). 기록: [deployment-manifest-p2.json](deployment-manifest-p2.json).

## 배포 (처음으로 DB 구조 변경 포함)

1. 서버 venv에 `reportlab 4.2.5`, `pillow 13.0.0`, `chardet 7.7.0` 설치, 한국어 CID 폰트 등록 확인.
2. 실행 중 시뮬레이션 0건 확인 → `maru-worker`·`maru-api` 중지 → `verify_recovery.py snapshot` (`/var/lib/maru/backups/pre-p2/`, integrity ok, 작품 6, S3 참조 35).
3. 바뀐 파일 22개 + 프론트 dist 교체(기존 파일은 `/opt/maru/.rollback/p2-20261129T091436Z/`).
4. **Alembic `949928de1d74 → a7c3e19f2b40`** (chat_messages, layout_lighting, artworks 심사 컬럼). 기존 작품 6개 모두 `approved`.
5. 서비스 시작, health 200.
6. 사전 스냅샷과 비교: 도메인 15개 테이블 중 **`alembic_version`(버전)·`artworks`(컬럼 추가)만 다르고**, 작품의 원래 컬럼 값 6행 동일, 나머지 13개 테이블 완전히 동일.

## 실서버 기능 확인 — `backend/tools/verify_ec2_p2.py`: pass

EC2 loopback API, 실제 private S3, 실제 worker. 검증 전용 비공개 전시 1개(스크립트 수정 중 미완 실행으로 2개 추가 생성됨). HTTP 30건 고정 계약 검증 통과.

| 항목 | 결과 |
|---|---|
| 채팅 POST → GET 이력 | ✅ |
| 소유자 업로드 작품 approved → 반려(사유 없으면 422 `REVIEW_NOTE_REQUIRED`) → 승인(사유 null) | ✅ |
| 영상: MP4(ftyp) 실제 S3 presigned PUT → complete 서명 검사 → `kind: video` 작품 | ✅ |
| 조명: 기본 version 0 → 저장 version 1 → 오래된 버전 409 → scene에 반영 | ✅ |
| 시안 복제 시 조명 복사 | ✅ |
| 실제 WS 잠금 배치 → 2명×1회 시뮬레이션(엔진 1.2.0) completed | ✅ |
| B 시안 + runId 서버 PDF (`application/pdf`, 7.7 KB) | ✅ |

## Mac 브라우저 검사 (배포 커밋, Chrome headless)

fixture 22 · auth 3 · 2D 3 · WS 4 · integration 8 통과. 실패 3건은 모두 A 화면 쪽:
- **3D "stale PUT 409" — 매번 실패(3/3).** `ChatPanel`이 편집기와 별도로 `CollaborationClient`를 하나 더 열어 같은 시안을 두 번 구독 → `placement.committed`가 2번 도착. 실제 버그(이벤트 중복 처리, 접속자 중복, 연결 2배). A 수정 필요 — 화면 dist만 재배포하면 됨.
- p1 키보드 이동(2/3 실패), p2 조명 테스트의 마지막 비회원 입장 단계(2/3 실패): 관람 캔버스 R3F 상태 조회 타이밍, 간헐적. 서버 조명 저장·동기화·충돌·복제 단계는 통과.
