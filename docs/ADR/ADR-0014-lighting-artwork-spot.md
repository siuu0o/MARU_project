# ADR-0014: 시안별 조명에 작품 스포트라이트 색·밝기 추가

- 날짜: 2026-12-19
- 결정: 사용자(B) 요청 "편집자가 편집할 때 조명을 조절하고 싶다". ADR-0012의 작품 스포트라이트는 색·밝기가 코드에 고정돼 있어 편집자가 바꿀 수 없다.
- 번호: 처음에는 ADR-0013이었다. 같은 날 A의 전시 포스터 ADR과 번호가 겹쳐 0014로 바꿨다(2026-12-19, 내용 변경 없음).
- 상태: Accepted (2026-12-19, A 승인 — 사용자 전달. B는 요청자로 승인)
- 계약 변경(이것 하나):
  - `contracts/domain.schema.json`의 `Lighting`에 **선택** 필드 `spot` 추가: `{ color: "#rrggbb", intensity: 0~3 }`. `spot`이 있으면 두 값 모두 필수.
  - `intensity`는 배수다. 1이 ADR-0012의 기본 밝기, 0이면 스포트라이트가 꺼진다. 기본 색은 `#ffe8c9`.
  - 경로·상태코드·WS는 그대로다. 기존 `GET/PUT /api/layouts/{id}/lighting`, scene의 `lighting`, `lighting.committed`를 그대로 쓴다.
- 호환:
  - `spot`이 없는 요청·저장값은 지금과 똑같이 동작한다. 서버는 저장된 적 없는 `spot`을 응답에 넣지 않는다(`null`도 아니다). 화면은 없으면 기본값을 쓴다.
  - DB 변경 없음(조명은 이미 JSON 한 칸에 저장한다). 마이그레이션 없음.
  - 시안 복제는 조명 JSON을 통째로 복사하므로 `spot`도 따라간다.
- 범위에 넣지 않은 것: 작품마다 다른 조명, 스포트라이트 위치·각도 저장(계속 배치에서 계산한다), 스포트라이트 개수 한도(12개) 변경.
- 구현 담당: 서버는 B. 화면은 ADR-0012의 연장으로 B가 한다 — `frontend/src/features/editor3d/lightingValues.ts`, `Lighting.tsx`(조명 설정에 항목 2개), `Editor3D.tsx`·`visitor/VisitorViewer.tsx`·`visitor/GalleryLook.tsx`(값 전달). 그 밖의 A 화면은 건드리지 않는다.
- 권한·잠금: 기존 조명 저장과 같다(owner/edit, 공개 중 409 `PUBLIC_LOCKED`, `expectedVersion`).
- 테스트: 계약 검사, 서버(spot 저장·생략·범위 밖 422·복제), 프론트 typecheck/build/unit, 조명을 쓰는 E2E.
- 롤백: 계약 커밋과 구현 커밋 revert. 저장된 `spot` 값은 JSON에 남아도 옛 서버 응답 검증에서 걸리므로, 되돌릴 때는 `spot`이 저장된 시안의 조명을 한 번 다시 저장한다.
