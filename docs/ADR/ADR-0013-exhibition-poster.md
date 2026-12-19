# ADR-0013: 전시 포스터 지정·변경·기본 이미지로 되돌리기

- 날짜: 2026-12-19
- 제안자/팀원 승인(A/B): A 제안. 사용자(A)가 "계약 승인 이미 받음"으로 A·B 합의를 확인(2026-12-19).
  서면 확인이 더 필요하면 이 계약 브랜치의 PR 리뷰 승인으로 남긴다.
- 상태: Accepted (계약). 백엔드 구현은 B 후속.

## 배경 및 현재 동작
- 전시 관리 화면(A)을 기존 디자인(`MARU_React_TypeScript.zip`)의 "전시 상세 관리"처럼 바꾸면서
  전시 포스터 미리보기와 `전시 포스터 변경`·`기본 이미지로 되돌리기` 버튼을 넣는다.
- 이미 있는 것:
  - 업로드 `POST /api/assets/uploads`는 `purpose: "poster"`를 받는다(PNG·JPEG, 8MB, 서버 검증 후 `ready`).
  - `Exhibition.posterUrl`(선택)이 계약에 있고, DB `exhibitions.poster_asset_id` 컬럼이 있다.
  - 공개 관람 소개(`GET /api/public/exhibitions/{id}`)는 `poster_asset_id`가 있으면 `posterUrl`을 준다.
- 없는 것: 전시에 포스터 자산을 **지정하는** 경로가 없다. `PATCH /api/exhibitions/{id}`는 `title`·`description`만 받고
  (`additionalProperties: false`), 전시 응답(`exhibition_dto`)은 `posterUrl`을 담지 않는다.

## 결정
1. `PATCH /api/exhibitions/{id}` 본문에 선택 필드 `posterAssetId: string | null`을 더한다.
   - 문자열: 이 전시에 올린 `purpose=poster`, `status=ready` 자산이어야 한다. 아니면 409 `ASSET_NOT_READY`,
     다른 전시의 자산이거나 없는 자산이면 404 `NOT_FOUND`.
   - `null`: 포스터를 지운다(화면은 기본 이미지로 표시). 생략: 그대로 둔다.
   - 권한·CSRF·`expectedVersion`(409 `VERSION_CONFLICT`)·`version`+1은 기존 제목·설명 수정과 같다.
2. 전시 응답(PATCH 응답, `GET /api/exhibitions/{id}`, `GET /api/exhibitions` 목록)은 포스터가 있으면 `posterUrl`을 담는다.
   - 공개 소개와 같은 방식의 임시 GET URL(S3 presigned, 만료 있음). 버킷은 계속 비공개다.
   - 포스터가 없거나 자산이 `ready`가 아니면 `posterUrl`을 생략한다.
3. 화면(A): 관리 화면 왼쪽 위에 2:3 포스터 미리보기. 포스터가 없으면 기본 이미지.
   `전시 포스터 변경`(파일 선택 → 업로드 → PATCH) / `기본 이미지로 되돌리기`(`posterAssetId: null`).
   안내 문구 "권장 비율 2:3 (예: 600 × 900px) · JPG, PNG · 최대 8MB"(서버 허용 형식과 같게 WebP는 쓰지 않는다).

## B 후속 (backend 담당, 이 브랜치에서 수정하지 않음)
- `schemas.ExhibitionPatch`에 `posterAssetId: str | None` 선택 필드(생략과 명시적 `null`을 구분: `model_dump(exclude_unset=True)`).
  현재 `test_native_request_schema_matches_contract[/api/exhibitions/{id}-patch]`가 이 계약과 불일치로 실패한다.
- `patch_exhibition`: 자산 검증(같은 전시, `purpose == "poster"`, `status == "ready"`) 후 `poster_asset_id` 저장/해제.
- `exhibition_dto`에 `posterUrl`(presigned, `visits.py`와 같은 방식) 추가. 목록·단건·PATCH 응답에 공통 적용.
- 이전 포스터 자산의 S3 객체 정리 여부는 B가 결정한다(남겨도 계약에는 영향 없음).

## 제외한 대안
- 포스터 전용 엔드포인트 `PUT /api/exhibitions/{id}/poster`: 경로가 늘고, 제목·설명과 같은 `expectedVersion` 흐름을 따로 만들어야 한다.
- 브라우저 localStorage에 이미지 저장: 단일 DB source-of-truth 위반(AGENTS.md).
- 공개 버킷 URL: S3 bucket public 금지.

## 영향 파일/계약
- `contracts/openapi.yaml`: PATCH 본문 필드 1개와 설명. operation 수 변화 없음(59).
- `contracts/domain.schema.json`: `Exhibition.posterUrl` 설명 1줄(구조 변화 없음, 32 types).
- 생성 타입 `frontend/src/lib/api/generated/**`(생성기로 재생성, 직접 편집 없음).
- `ws.protocol.md`, fixtures 변경 없음.

## 마이그레이션 및 호환성
- 추가만 있다. 컬럼 `poster_asset_id`가 이미 있어 migration이 필요 없을 수 있다(B 확인).
- B 구현 전 서버에 `posterAssetId`를 보내면 422가 난다. A 화면은 포스터를 바꿀 때만 이 필드를 보내므로
  제목·설명 저장은 영향이 없다.

## 보안/비용/AWS 영향
- 기존 업로드 검증(MIME·크기·signature)과 비공개 버킷·presigned GET을 그대로 쓴다. 새 AWS 서비스 없음.

## 변경 후 테스트
- `python tools/check_contracts.py`: PASS (59 operations, 32 domain types, fixtures 유효).
- backend `pytest -q`(Windows, 2026-12-19, 통합 86abc38 기준): 247 passed, 2 xfailed, 2 failed.
  - 실패 1: `test_native_request_schema_matches_contract[/api/exhibitions/{id}-patch]` — B 구현 전까지 의도된 실패(계약 선행).
  - 실패 2: `test_floorplan.py::test_official_fixture_detects_internal_axes_and_bounded_meters` — 변경 전에도 같은 실패
    (한글 경로에서 `cv2.imread`가 None). 이 변경과 무관.

## 롤백
- 이 계약 커밋을 revert하고 생성 타입을 재생성.
