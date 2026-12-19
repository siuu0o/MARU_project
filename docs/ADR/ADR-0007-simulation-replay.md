# ADR-0007: 시뮬레이션 재생(replay) 데이터 추가 (M11)

- 날짜: 2026-11-29
- 제안/승인: 사용자(B) 지시 "공동(A+B 승인) / feature/contract-sim-replay". 목적은 발표에서 A/B 시안별 관람객 점 이동과
  쌓이는 히트맵 애니메이션.
- 상태: Accepted

## 배경
기존 결과는 반복 평균 누적 히트맵(`heatmap.json`)과 반복마다 표본 최대 3명의 칸 목록(`paths.json`)뿐이라
"누가 언제 어디 있었는지"를 재생할 수 없다.

## 결정
1. **`SimulationReplay`**(domain): S3에 따로 저장하는 재생 본문.
   `{version:1, layoutId, repetition, tickSec, agentCount, durationSec, frames:[{t, p:[[agentId, xM, zM, state], …]}]}`
   - 기록 대상: 시안별 **첫 반복(repetition 0)**만, 시뮬레이션 시간 **1.0초** 간격(엔진 tick 0.5초 → 2 tick마다), `t`는 0부터.
   - `p`: 그 시각 **전시장 안에 있는 관람객만**(입장 전 WAITING·퇴장 후 FINISHED 제외). 좌표는 §5와 같은 미터(x 오른쪽, z 아래),
     격자 칸 중심, 소수 둘째 자리.
   - `state`: 0 = 걷는 중(WALKING/EXITING/목표 선택), 1 = 감상 중(VIEWING), 2 = 그 tick에 혼잡 때문에 대기.
   - 생성 타입 한계: 프론트 생성기가 `prefixItems`를 지원하지 않아 `p`는 `Array<Array<unknown>>`로 생성된다. A는 `[number, number, number, 0|1|2]`로 좁혀 쓴다.
2. **`SimulationReplayRef`**(domain) + 결과 API 시안 항목의 선택 필드 `replay: SimulationReplayRef | null`
   (`url, tickSec, repetition, agentCount, durationSec`). 본문은 크기 때문에 결과 응답에 넣지 않고 URL만:
   S3 설정 시 임시 GET URL(1시간), 미설정(로컬) 시 기존 heatmap/path와 같이 `data:` URL.
3. **표준편차 필드는 추가하지 않음**: 이미 `metrics`에 반복 간 표준편차 `std_meanTravelDistanceM`, `std_meanTravelTimeSec`,
   `std_meanCongestionWaitSec` 등이 있다(ADR-0002). 계약 `metrics` 설명에 키 규칙을 적었다.

## 크기 예상
프레임 수 ≈ 첫 반복 시뮬레이션 길이(초), 프레임당 크기 ≈ 15 + 25 × (동시 체류 인원) 바이트.
기본값(100명, 시간당 60명 입장, 감상 30~70초)은 동시 체류 수 명 × 약 6,000초 → 수백 KB~1 MB 예상.
시간당 입장 수를 크게 하면 동시 인원이 늘어난다. 3 MB 초과 시 worker가 경고 로그를 남긴다(실측은 B 구현 결과에 기록).

## 호환성
- `replay`는 **선택 필드**: 이 변경 전 결과와 재생 기록이 없는 결과는 `null`(또는 생략)로 유효하다.
- 기록은 수동 관찰만 한다: 난수를 쓰지 않아 기존 지표·히트맵·경로 JSON은 기록 유무와 무관하게 동일(B 테스트로 보장).
- 재생 기록 자체는 계산 불변(테스트로 보장). 단, 재생 데모용 혼잡 조건(시간당 600명 이상) 검증 중 **3명 이상이 고리 모양으로
  서로의 칸을 원하는 교착**(1칸 출입구의 입·퇴장 혼잡)이 재현되어 엔진을 **1.3.0**으로 올렸다: 2명 맞교환 → 우회 → 둘 다 실패할 때만
  고리 전체를 한 칸 회전(칸당 1명 유지, 난수 미사용). 맞교환·우회가 모두 막히는 순간이 생기는 혼잡한 실행은 결과가 달라질 수 있고
  (예전엔 기다리거나 교착), 그런 순간이 없는 실행은 1.2.0과 같은 결과다(공식 benchmark·기존 테스트 통과).
  같은 버전에 A* 휴리스틱(목표 집합까지 맨해튼 거리)을 목표별 거리표로 캐시 — 결과 해시 동일, 속도 20~25% 향상.
  1.2.0과 1.3.0 결과는 섞어 비교하지 않는다.

## 영향
- 계약: domain 28 → 30 types(SimulationReplayRef, SimulationReplay), OpenAPI 결과 응답 시안 항목에 `replay` 추가(operation 수 54 그대로).
- B: 엔진 기록, worker S3 저장(`simulations/{runId}/{layoutId}/replay.json`), DB 컬럼(재생 키·메타) 마이그레이션, 결과 API.
- A: 재생 화면(점 이동, 누적 히트맵).
- 롤백: 계약 커밋 revert + 생성 타입 재생성, B 마이그레이션 downgrade.
