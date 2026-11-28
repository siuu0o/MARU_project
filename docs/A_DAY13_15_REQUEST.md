# A 요청서 — Day 13~15 프론트 작업

작성: B, 2026-11-29. 기준 브랜치 **`feature/b-day13-integration`** (여기서 새 `feature/a-*` 브랜치를 따서 작업).
서버 API는 아래 항목 모두 구현·테스트 완료. 계약은 `contracts/openapi.yaml`(48 ops), 생성 타입 `frontend/src/lib/api/generated/contract.ts`.

## 0. 먼저 할 것

- A의 `feature/a-recent-exhibition-navigation`(93bd3d1, management-sheet 포함)을 이 기준에 merge. B가 `git merge-tree`로 확인한 결과 **충돌 없음**.
- 계약이 확정 ZIP과 달라졌다(ADR-0003, 47→48 ops). `.team-reference/MARU_v3_team_contract`를 기본값으로 읽는
  `frontend/scripts/generate-contracts.py`, `check-browser-contracts.py` 등은 저장소 `contracts/` 기준으로 바꿔야 한다.
  생성 타입은 B가 생성기로 재생성해 두었다(Mac에서 생성해 `source-hashes.json` 키가 `/` 구분자로 바뀜, 내용 해시는 정상).

## 1. 결과 분석 화면 (M11 히트맵, M13 비교) — 우선순위 높음

지금은 시뮬레이션 탭과 결과 분석 탭이 같은 카드만 보여 준다. 결과 분석 탭을 분리해 다음을 표시.

**A/B 히트맵 (M11)**
- 데이터: `GET /api/simulations/{runId}/results` → 각 시안 `heatmapUrl`(private S3 presigned, 브라우저 GET CORS 허용됨)의 JSON
  `{ rows, cols, cellSizeM, counts: number[] }`.
- `counts`는 row-major. 칸 `(r, c)` = `counts[r * cols + c]`, 범위 x ∈ [c·cellSizeM, (c+1)·cellSizeM), z ∈ [r·cellSizeM, …).
  2D 캔버스와 같은 미터 좌표계(x 오른쪽, z 아래)라 평면도 위에 반투명 사각형으로 겹치면 된다.
- A안/B안은 **같은 색 스케일**(두 시안 최대값 공통)로 나란히. 값은 "0.5초 tick 점유 합의 반복 평균"이라 단위 표기는 "상대 혼잡도" 정도로.
- `pathUrl` JSON의 `repeatPaths[].samplePaths[].cells`([row, col] 목록)로 대표 경로를 선으로 그리면 좋음(선택).

**지표**
- 결과 `metrics` 키(엔진 1.2.0): `meanTravelDistanceM`, `meanTravelTimeSec`, `meanCongestionWaitSec`, `completedVisitors`,
  작품별 `visitRate_{artworkId}`, `meanStaySec_{artworkId}`(**조각 포함**, ADR-0002), 각각의 반복 간 `std_*`,
  반복 내 개인 편차 평균 `stdTravelDistanceM`/`stdTravelTimeSec`/`stdCongestionWaitSec`.
- 작품별 방문율·평균 감상시간 표(작품 제목은 artworks 목록으로 매핑)를 추가 권장.
- `engineVersion`을 표시하고, 다른 엔진 버전 결과끼리 나란히 비교하지 않는다는 문구.

**관측/예측 비교 (M13)**: `GET /api/exhibitions/{id}/observations/compare?layoutId=&runId=`
- `sessionCount`, `observed.meanViewDurationSecByArtwork`, `observed.artworkViewCount`, `limitations`(그대로 노출).
- 히트맵 비교는 **raw `counts` 금지**. 단위가 다르다(시뮬=0.5초 tick·N명, 관측=위치 기록 수·전체 세션).
  `observed.heatmapShare` vs `simulated.heatmapShare`(칸별 비율, 합 1) 또는
  `*.heatmapDwellSecPerVisitor`(1명당 칸별 체류 초)를 쓴다. 각 객체의 `heatmapUnits`에 설명 문자열이 있다.
- 관측 세션 1~9개면 "탐색용, 일반화 불가" 표시 필수(계획 §11.3). 관측 0개면 `heatmapDwellSecPerVisitor`가 `null`.

## 2. 비회원 동의 → 1인칭 관람 → 로그 (M12, M13, AT-16/17)

현재 `PublicExhibitionPage`는 공개 소개까지만 있다. 이어서:

1. `GET /api/public/exhibitions/{id}` → `{exhibitionId, title, description, posterUrl?, finalLayoutId}` (로그인 불필요).
2. 동의 화면: 위치·작품 열람 기록 수집 목적/보관/철회 안내. **거절 시 아무 API도 호출하지 않는다 (AT-16).**
3. 동의: `POST /api/visits/start` `{ exhibitionId, consent: { accepted: true, version: "<동의문 버전 문자열>" } }`
   → 201 `{ sessionId, visitToken, layoutId, expiresAt }`. 토큰은 메모리/세션 범위로만 보관, 로그·URL에 넣지 않는다.
4. `GET /api/visits/{sessionId}/scene` (`Authorization: Bearer <visitToken>`) → 일반 `Scene`. 1인칭 3D 관람(기존 R3F 재사용, 편집 불가).
5. 로그: `POST /api/visits/{sessionId}/events` `{ events: [...] }` — 한 번에 1~60개, 각
   `{ tSec(세션 시작 기준 초, ≥0), xM, zM(미터, ≥0), type: "position"|"view_start"|"view_end", artworkId? }`.
   **위치는 1초 간격**으로 모아 보내기(계획 M13). 작품 상세를 열면 `view_start`, 닫으면 `view_end`(같은 artworkId).
   서버가 관측 히트맵 환산에 위치 기록 간격 중앙값을 쓰므로 간격을 일정하게 유지.
6. 종료 `POST …/finish` 본문 `{}` → `{status:"finished"}`. 철회 `POST …/revoke` 본문 `{}` → `{deleted:true}` (기록 삭제).
   회원 세션 쿠키/CSRF와 혼용하지 않는다.
- 비공개 전시나 동의 전에는 scene을 요청하지 않는다(서버도 거부).

## 3. 설치안 출력 버튼 (M14, AT-18)

- 선택한 시안 ID로 `GET /api/layouts/{id}/export.csv`, `GET /api/layouts/{id}/summary.json` (회원 세션 쿠키, 같은 origin이라 `<a href download>` 가능).
- 선택 시안은 `finalLayout`과 별개. 다운로드가 `finalLayout`을 바꾸지 않음을 UI 문구로 명시.

## 4. 시안 이름 변경 (ADR-0003)

- `api.call('patch_api_layouts_id', { params: { id }, body: { name } })`, 이름 1~40자(공백만 불가 → 422).
- owner/edit만, 공개 중 409 `PUBLIC_LOCKED`. 성공 시 `Layout` 반환, `version` 불변.
- 다른 참여자에게는 WS `layout.committed`(`action: "renamed"`)가 가며 기존 목록 재조회 로직이 그대로 동작.

## 5. 선택(시간 남으면)

- 드래그로 다른 벽 이동(가까운 벽에 snap). 지금은 벽 클릭/연결 벽 선택/3D 클릭으로 가능.

## 6. 완료 기준 (A)

- `npm ci && npm run typecheck && npm run build`, unit, 관련 실서버 E2E(신규 관람/분석/출력 포함) 통과 기록.
- AT-16(거절 시 기록 없음), AT-17(동의→관람→로그→철회), AT-18(B 시안 CSV, finalLayout 불변) 브라우저 증거.
- 브랜치 push 후 SHA 공유 → B가 통합·EC2 배포·실서버 확인.

## B 쪽 변경 요약 (참고)

`feature/b-day13-integration @ 67071de`: 조각 감상 대상 + 출입구 교착 해소(엔진 1.2.0, ADR-0002),
시안 이름 변경 API(ADR-0003), 지표 키 정리, WS 서버측 종료 예외 수정, 관측/예측 단위 정렬 필드.
backend 164 passed·2 xfailed, 계약 48 ops PASS, 실서버 브라우저 E2E(WS 4, 통합 7) 통과. **EC2 미배포.**
