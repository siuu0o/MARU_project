# 시뮬레이션 재생(ADR-0007) 구현 결과 — B

검증일 2026-11-29, Mac(arm64, Python 3.12). 브랜치 `feature/contract-sim-replay`(계약) → `feature/b-sim-replay`(B).

## 변경 파일
- 계약: `contracts/domain.schema.json`(SimulationReplay, SimulationReplayRef), `contracts/openapi.yaml`(결과 시안 항목 `replay`, metrics `std_*` 설명), 생성 타입(생성기), `docs/ADR/ADR-0007-simulation-replay.md`.
- B: `backend/app/simulation/engine.py`(1초 프레임 기록, 고리 교착 회전, 휴리스틱 캐시, 엔진 1.3.0), `worker.py`(replay.json S3 저장·3MB 경고),
  `api/simulations.py`(replay 참조), `models.py` + 마이그레이션 `c41d8e7a9f12`, `logging_config.py`(`sizeBytes` 허용),
  `scripts/seed_demo_exhibition.py`, 테스트 `test_simulation_replay.py`·`test_seed_demo.py`, 기존 worker·storage 테스트 기대값 갱신.

## 검사
- backend 전체 pytest 통과(아래 실행 기록), 계약 54 ops / 30 types PASS, 프론트 `npm ci && npm run typecheck` 통과.
- 재생 기록 켬/끔 결과 동일, 같은 seed 재실행 시 replay 동일, 모든 점이 전시장 안·벽/조각 칸 밖, `t`가 0부터 1초 간격, 계약 스키마 검증.
- 엔진 1.3.0 vs 1.2.0: 공식 fixture(100×2×10), 조각 전시실(60/h), 기본 8×8(600/h) **결과 해시 동일**. 고리 교착이 생기던 혼잡 조건만 달라짐(이전엔 실패).
- 공식 benchmark 1.3.0: 2.54초(1.2.0 2.8초).

## 데모 전시 + 실측 (로컬 실제 API·worker·로컬 객체 저장소)
`seed_demo_exhibition.py`: 12×8 m, 아래 벽 가운데 2 m 입구, 회화 8점, 예시안(입구 주변 6+2점)/A안(네 벽 분산). 배치 16건 서버 검증 통과, 재실행 시 "이미 있음".

**정정(2026-11-29):** 처음 잰 수치는 외곽 벽 방향 버그(동·남쪽 벽 frontSign -1, `fix: boundary walls … face into the room`) 때문에
동·남쪽 벽 작품이 시뮬레이션에서 빠진 상태였다(예시안 8점 중 1점만 집계). 아래는 수정 후 다시 잰 값이며 두 시안 모두 8점 전부 집계된다.

| 조건 (80명) | 처리(Mac) | 예시안 (입구 몰림) | A안 (분산) |
|---|---|---|---|
| 240/h, 감상 20~40초, 3회 (**권장**) | 35초 | 대기 318초, 입구 띠 점유 74%, 동시 최대 46, replay 1.19 MB | 대기 4.9초, 입구 띠 11%, 동시 최대 29, replay 467 KB |
| 같은 조건 10회 | 136초 | 대기 521초 ±235, 입구 띠 67% | 대기 6.5초 ±5.2, 입구 띠 12% |

재생 파일은 3 MB 미만(경고 없음). 예시안은 입구 쪽 벽에 작품 6점이 몰려 관람객이 입구 통로에 서서 감상해 크게 막힌다 → 발표 의도대로
"예시안은 입구가 붐비고, A안은 동선이 길지만 고르게 퍼진다". 혼잡해서 계산이 길어지므로 EC2(t3.small) 발표용은 **3회 반복으로 미리 실행** 권장.
600명/시간 이상은 전시장이 포화된다.

## 미완료
- 재생 화면은 B가 구현(ADR-0008). EC2 배포(마이그레이션 `c41d8e7a9f12`, `e8b2f6a1c3d4` 포함), EC2에서 데모 스크립트 실행.
- 생성기가 `prefixItems`를 지원하지 않아 `p`가 `Array<Array<unknown>>` — A가 튜플로 좁혀 사용.
