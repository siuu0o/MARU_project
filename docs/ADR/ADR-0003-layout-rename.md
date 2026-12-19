# ADR-0003: 시안 이름 변경 API 추가

- 날짜: 2026-11-26
- 제안자/팀원 승인(A/B): B 제안. **A·B 회의에서 합의** (B가 회의 결과로 진행 지시, A 구두 동의 — B 전달).
  A의 별도 서면 확인이 필요하면 이 PR 리뷰 승인으로 남긴다.
- 상태: Accepted
- 배경 및 현재 동작: v3 계약에는 시안 생성(`POST /api/exhibitions/{id}/layouts`), 복제, 삭제만 있고
  이름 변경이 없다. EC2 실사용 중 사용자가 시안 이름을 바꿀 수 없다고 보고했다 (2026-11-26).
- 변경 이유/서비스상 이익: "A안/B안 복제"처럼 만든 뒤 의미 있는 이름(예: "동선 개선안")으로 바꿀 수 있어야
  시뮬레이션·결과 분석·설치안 출력에서 시안을 구분할 수 있다.
- 결정안:
  - `PATCH /api/layouts/{id}` 본문 `{ "name": string(1~40) }`, 추가 필드 거부. 응답 200 `Layout`.
  - 권한·잠금은 기존 복제/삭제와 동일: 세션 + `X-CSRF-Token`, owner/edit만, view 403, 공개 상태 409, 없는 시안 404, 검증 422.
  - 이름만 바꾸며 `Layout.version`과 배치는 바꾸지 않는다 (진행 중 편집의 expectedVersion을 깨지 않기 위해).
  - WS `layout.committed`를 `action: "renamed"`로 전시 전체에 방송 (기존 클라이언트는 이 이벤트로 목록을 재조회).
- 제외한 대안: 생성 API 재사용/삭제 후 재생성(배치·시뮬레이션 참조가 끊김), `version` 증가(동시 편집 충돌 유발).
- 영향 파일/계약: `contracts/openapi.yaml`(operation 47→48), `contracts/ws.protocol.md`(설명 1줄),
  생성 타입 `frontend/src/lib/api/generated/**`(생성기로 재생성), backend `geometry_layout.py`/`schemas.py`/테스트.
  domain schema·DB migration 변경 없음.
- 마이그레이션 및 과거 fixture 호환성: 기존 operation·DTO 불변, fixture 불변. 추가만 있으므로 기존 클라이언트 호환.
- 보안/비용/AWS 영향: 없음 (기존 인증·CSRF·권한 dependency 재사용).
- A 후속: 시안 이름 변경 UI. A의 계약 일치 검사 스크립트 중 `.team-reference` ZIP과 비교하는 것은
  이제 ZIP(47 ops)과 저장소 계약(48 ops)이 다르므로 저장소 계약 기준으로 갱신이 필요하다.
- 변경 후 테스트: `tools/check_contracts.py` 48 ops PASS, backend 신규 rename 테스트 + 전체 pytest, frontend typecheck/build.
- 롤백 방법: 이 계약 커밋과 backend 구현 커밋을 revert하고 생성 타입을 재생성.
