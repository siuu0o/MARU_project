# ADR-0017: 최종 시안 확정 풀기("선택 안 함")

- 날짜: 2026-12-20
- 제안: B(사용자 요청 "관리에서 최종 시안에 선택 안 함이 있어야지"). 초안 작성 B(Claude).
- 상태: **Accepted** — B(사용자) 결정 2026-12-20, A 승인 2026-12-20(사용자 전달).

## 배경
- ADR-0016 이전에 만든 전시는 A안이 자동으로 확정돼 있다. 확정된 시안은 승인 요청(ADR-0010)과 "시안 제안하기"(ADR-0015)
  대상이 아니어서, 팀이 아무것도 정하지 않았는데도 A안을 제안할 수 없다.
- `PUT /api/exhibitions/{id}/final-layout`은 `layoutId` 문자열만 받아서 한 번 확정하면 되돌릴 방법이 없다.

## 결정안
- 같은 `PUT …/final-layout`의 `layoutId`에 `null`을 허용한다. `null`이면 `finalLayoutId=null`, 전시 `version`+1.
- 소유자만, `expectedVersion` 검사는 기존과 같다.
- 공개 중에는 풀 수 없다: 409 `PUBLIC_LOCKED`(공개는 최종 시안이 있어야 한다, AT-11).
- 대기 중인 승인 요청은 건드리지 않는다(확정할 때만 superseded로 닫는다).
- 화면(A 영역, 사용자 지시로 B가 수정): 관리의 "최종 시안" 선택에 "선택 안 함"을 고를 수 있게 한다. 공개 중에는 고를 수 없다.

## 영향을 받는 파일/계약
- `contracts/openapi.yaml`: 요청 본문 `layoutId`를 `string | null`로, 설명 한 줄. 경로·응답·상태코드 추가 없음.
- 생성 타입 재생성. `domain.schema.json`, `ws.protocol.md` 변경 없음.
- 백엔드: `FinalLayoutWrite.layoutId`, `set_final_layout`. 프론트: `ExhibitionPage.tsx`의 선택 한 줄.

## 마이그레이션 / 보안 / 비용
- DB 변경 없음. 권한 범위는 기존 확정과 같다(소유자, CSRF). AWS 영향 없음.

## 테스트
- 소유자가 null로 풀면 200, `finalLayoutId == null`, version+1, 대기 요청 유지. 공개 중 409. edit/view 403.

## 롤백
- 계약 한 줄과 서버 분기, 화면 옵션을 되돌리면 된다. 이미 푼 전시는 소유자가 다시 확정하면 된다.
