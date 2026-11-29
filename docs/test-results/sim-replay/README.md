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

| 조건 (80명, 3회) | 처리 | 예시안 | A안 |
|---|---|---|---|
| 240/h, 감상 20~40초 (**권장**) | 8.2초 | 입구 띠 점유 65%, 대기 1.7초, 동시 최대 9, replay 106 KB | 입구 띠 2%, 대기 3.6초, 동시 최대 21, replay 319 KB |
| 180/h, 20~50초 | 8.2초 | 67%, 1.1초, 8, 119 KB | 2%, 2.0초, 19, 354 KB |
| 120/h, 30~60초 | 7.7초 | 71%, 0.8초, 7, 151 KB | 1%, 1.6초, 17, 437 KB |
| 600/h, 30~70초 (포화) | 95초(3회)/348초(10회) | 대기 591초, 동시 66, replay 890 KB | 대기 950초, 동시 74, replay **1.68 MB** |

재생 파일은 모든 조건에서 3 MB 미만(경고 없음). 600명/시간 이상은 80명이 수 분 안에 입장해 전시장이 포화되고
계산이 오래 걸린다(EC2는 더 느림) → 발표는 권장 조건 사용. 권장 조건에서 "예시안은 입구에 몰림, A안은 동선이 길고 고르게 퍼짐"이 히트맵으로 보이며,
평균 대기는 A안이 약간 길다(체류·이동이 길어서).

## 미완료
- A 재생 화면(점 이동·누적 히트맵), EC2 배포(마이그레이션 `c41d8e7a9f12` 포함), EC2에서 데모 스크립트 실행.
- 생성기가 `prefixItems`를 지원하지 않아 `p`가 `Array<Array<unknown>>` — A가 튜플로 좁혀 사용.
