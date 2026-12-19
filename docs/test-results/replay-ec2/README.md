# 재생 데이터·벽 방향 수정·재생 화면 EC2 배포 (ADR-0007, ADR-0008)

일시 2026-11-29 KST (UTC 11:53~12:05), 담당 B. 배포 커밋 `4296b6e` (`feature/b-day13-integration` = B 재생 데이터·화면 + 벽 방향 수정 + A `feature/a-shared-collaboration`).
기록 [deployment-manifest-replay.json](deployment-manifest-replay.json).

## 배포 전 Mac 검증 (배포 커밋)
backend 215 passed·2 xfailed, 계약 54 ops/30 types, 프론트 npm ci·typecheck·build, unit 34.
브라우저(Chrome): fixture 22, auth 3, 2D 3, **3D 4**(A 채팅 WS 공유 수정으로 Mac에서 처음 전부 통과), integration 8, WS ×3 12, p1 8, p1 이동 ×3 6, p2 5, p2 조명·외곽벽 ×3 6 — 실패 0.

## 배포
- 실행 중 작업 0 확인 → 서비스 중지 → `verify_recovery.py snapshot` (`/var/lib/maru/backups/pre-replay/`, integrity ok, 벽 43, 배치 16).
- 바뀐 파일 17개 + 프론트 dist 교체(기존 `/opt/maru/.rollback/replay-20261129T115349Z/`). 새 의존성 없음.
- Alembic `a7c3e19f2b40 → c41d8e7a9f12`(재생 컬럼) `→ e8b2f6a1c3d4`(외곽 벽 안쪽). 엔진 `maru-a-star-1.3.0`. API/nginx/worker active, health 200.
- **데이터 대조(사전 스냅샷 기준):** 다른 테이블은 `alembic_version`, `simulation_results`(새 컬럼만, 기존 컬럼 값 동일), `walls`(front_sign만).
  벽 20개(전시 10개의 동·남쪽 외곽 벽) front_sign −1 → +1, 위치·크기 불변. **배치 16건 완전히 동일** — 운영 데이터에 바깥을 향한 외곽 벽 작품은 없었다.
  벽 방향 보정은 자동 downgrade가 없으므로 되돌릴 때는 사전 스냅샷 DB로 복원.

## 실서버 확인
- `seed_demo_exhibition.py`(EC2, 실제 private S3): 데모 전시 `MARU 발표 데모 전시` 생성, 회화 8점 업로드, 배치 16건 서버 검증 통과. 계정 `maru-demo@example.com`(비밀번호는 저장소에 기록하지 않음).
- 권장 조건(80명, 240/h, 감상 20~40초, 3회): 요청→완료 **122.1초**(t3.small).

| | 예시안 | A안 |
|---|---|---|
| 집계된 작품 | 8/8 | 8/8 |
| 평균 혼잡 대기 | 464.6초 | 5.9초 |
| 평균 이동 거리 | 30.8 m | 46.4 m |
| 동시 최대 인원 | 60 | 31 |
| 재생 파일 | 실제 S3 서명 URL 200, 1.52 MB, 2,609 프레임 | 200, 391 KB, 1,384 프레임 |
| 서명 없는 같은 URL | 403 (비공개 유지) | 403 |

Mac 로컬 측정과 수치가 조금 다른 것은 작품 ID가 달라 같은 seed에서도 관람객 선호 배정이 달라지기 때문이며, "예시안 입구 병목 / A안 분산" 결론은 같다.
발표 전에 이 조건으로 미리 실행해 두는 것을 권장(EC2 약 2분).

## 남은 것
- 외부 HTTPS(터널)로 실제 두 기기 AT-20, 배포된 재생 화면을 브라우저로 확인.
