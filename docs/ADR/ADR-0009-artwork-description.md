# ADR-0009: 작품 설명(description) 추가, 작품별 승인 UI 제거

- 날짜: 2026-12-19
- 제안자/팀원 승인(A/B): A 제안. 사용자(A)가 "계약 승인 이미 받음"으로 A·B 합의를 확인(2026-12-19).
  서면 확인이 더 필요하면 이 계약 브랜치의 PR 리뷰 승인으로 남긴다.
- 상태: Accepted (계약). 백엔드 구현은 B 후속.

## 배경 및 현재 동작
- 작품 카탈로그 케밥 메뉴는 `작품 수정`(이름만), `작품 심사`(소유자), `작품 삭제`였다.
- 계약 `Artwork`에는 설명 필드가 없고, `PATCH /api/exhibitions/{id}/artworks/{artworkId}`는 `{title}`만 받는다
  (`additionalProperties: false`). DB `artworks`에도 설명 컬럼이 없다. 전시(`Exhibition.description`, 400자)에만 있다.

## 결정
1. 작품 설명
   - `domain.schema.json` `Artwork.description`: `string`, `maxLength 400`, 선택 필드. 서버는 항상 채워 보낸다(없으면 `""`).
   - `PATCH …/artworks/{artworkId}` 본문: `title`(필수, 1~120) + `description`(선택, 0~400). 그 외 필드 거부 유지.
     `description` 생략 시 기존 값 유지, `""`이면 설명 삭제. 권한·CSRF·공개 잠금(409)·검증(422)은 기존 이름 변경과 같다.
   - 응답 200 `Artwork`. 작품 등록(`POST …/artworks`) 본문은 이번 변경에서 바꾸지 않는다.
2. 작품별 승인(ADR-0006 §2) — 사용자 결정 "작품별 승인 기능 삭제"(2026-12-19)
   - A: 카탈로그 케밥 메뉴는 `작품 수정`·`작품 삭제`만 둔다. 심사 창과 승인 상태 표시를 제거한다.
   - 이 ADR은 `reviewStatus`·`reviewNote`·`POST …/review`·WS `artwork.reviewed`·`ARTWORK_NOT_APPROVED`/`ARTWORK_REJECTED`
     계약을 삭제하지 않는다(기존 클라이언트·테스트 호환). 서버 동작 변경과 계약 정리는 아래 B 후속에서 별도 합의한다.

## B 후속 (backend 담당, 이 브랜치에서 수정하지 않음)
- `artworks.description` 컬럼(String(400), 기본 `""`) migration, 응답 직렬화에 `description` 포함.
- `schemas.ArtworkPatch`에 `description: str | None = Field(default=None, max_length=400)` 수준의 선택 필드 추가.
  현재 `test_native_request_schema_matches_contract[...artworks/{artworkId}-patch]`가 이 계약과 불일치로 실패한다.
- 승인 UI 제거에 맞춰: edit 멤버 업로드도 `approved`로 등록하거나, 공개 전환의 `ARTWORK_NOT_APPROVED` 검사를 없앨지 결정.
  그대로 두면 edit 멤버가 올린 작품이 배치된 전시는 UI에서 승인할 방법이 없어 공개 전환이 막힌다.

## 제외한 대안
- 설명을 브라우저 localStorage에 저장: 단일 DB source-of-truth 위반(AGENTS.md).
- `Exhibition.description` 재사용: 작품 단위가 아니다.

## 영향 파일/계약
- `contracts/domain.schema.json`(Artwork 필드 1개), `contracts/openapi.yaml`(PATCH 본문 1개 필드·설명).
- 생성 타입 `frontend/src/lib/api/generated/**`(생성기로 재생성, 직접 편집 없음).
- `ws.protocol.md`, fixtures 변경 없음. 기존 fixture는 선택 필드 추가라 그대로 유효.

## 마이그레이션 및 호환성
- 추가만 있으므로 기존 응답·요청 호환. B 구현 전 서버에 `description`을 보내면 422가 나므로,
  A 화면은 설명이 바뀐 경우에만 `description`을 보낸다.

## 보안/비용/AWS 영향
- 없음(텍스트 400자, 기존 인증·CSRF·권한 재사용).

## 변경 후 테스트
- `python tools/check_contracts.py`: PASS (54 operations, 30 domain types, fixtures 유효).
- backend `pytest -q`(Windows, 2026-12-19): 213 passed, 2 xfailed, 2 failed.
  - 실패 1: 위 PATCH 요청 스키마 불일치 — B 구현으로 해소 예정(의도된 계약 선행).
  - 실패 2: `test_floorplan.py::test_official_fixture_detects_internal_axes_and_bounded_meters` — 변경 전 통합 브랜치에서도 동일 실패
    (`cv2.imread`가 None, 한글 경로 환경 문제로 추정). 이 변경과 무관.

## 롤백
- 이 계약 커밋을 revert하고 생성 타입을 재생성.

## B 승인과 서버 구현 (2026-12-19)
- B(사용자)가 이 계약에 동의했다("동의, 서버까지 해줘"). A·B 두 사람 승인 완료.
- 서버 구현(`feature/b-artwork-description`):
  - `artworks.description` 컬럼(String(400), 기본 `""`), migration `b9d3e5f7a1c2`. 모든 작품 응답(목록, 시안 scene, PATCH 응답 등)에 `description`을 항상 포함한다.
  - `PATCH`: `description` 생략 시 유지, `""`이면 삭제, 앞뒤 공백 제거. 401자 이상, `null`, 숫자, 그 외 필드는 422(저장 안 함). 권한·CSRF는 이름 변경과 같다.
- 작품별 승인 처리 결정(사용자: "작품별 승인은 필요없고 최종 시안 승인이 필요"):
  - 새로 올리는 작품은 owner·edit 구분 없이 **바로 `approved`**. 같은 migration이 기존 `pending`·`rejected` 작품을 `approved`로 바꾸고 반려 사유를 지운다(downgrade는 설명 칸만 지우고 승인은 되돌리지 않음).
  - `reviewStatus`·`POST …/review`·`ARTWORK_NOT_APPROVED`는 계약 호환을 위해 남긴다. 모든 작품이 승인 상태라 공개 전환과 관람 화면이 더는 막히지 않는다.
  - 원래 필요했던 **최종 시안 승인(요청 → 승인/반려)** 은 새 기능이라 별도 ADR-0010에서 계약을 제안한다.
- 검증: backend `pytest -q` 218 passed, 2 xfailed(Mac). `tools/check_contracts.py` PASS. 생성 타입 재생성 결과 변경 없음.
