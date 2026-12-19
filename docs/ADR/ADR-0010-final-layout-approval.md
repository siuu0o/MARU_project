# ADR-0010: 최종 시안 승인 요청 (요청 → 승인/반려)

- 날짜: 2026-12-19
- 제안: B(사용자 결정 "작품별 승인은 필요없고 최종 시안 승인이 필요", "요청 → 승인/반려 절차"). 초안 작성 B(Claude).
- 상태: **Accepted (계약)** — B(사용자) 결정 2026-12-19. A 승인은 사용자가 2026-12-19에 전달("A가 승인했어").
  서면 확인이 더 필요하면 계약 브랜치 `feature/contract-final-layout-approval`의 PR 리뷰 승인으로 남긴다. A 화면은 후속.

## 배경 및 현재 동작
- 최종 시안은 owner만 `PUT /api/exhibitions/{id}/final-layout {layoutId, expectedVersion}`으로 바로 확정한다. edit 멤버는 확정할 수 없고, 확정해 달라고 알릴 방법도 없다.
- 작품별 승인(ADR-0006 §2)은 ADR-0009로 제품에서 빠졌다. 실제로 필요한 승인은 "어느 시안을 최종으로 할지"를 owner가 결정하는 일이다.

## 결정(제안)
1. 새 도메인 타입 `FinalLayoutRequest`
   - `id`, `exhibitionId`, `layoutId`, `layoutName`(요청 시점 이름), `layoutVersion`(요청 시점 배치 버전),
     `requestedBy {userId, name}`, `message`(0~300, 기본 `""`), `status: pending | approved | rejected | withdrawn | superseded`,
     `decisionNote`(반려 사유, 승인·대기 중에는 `null`), `decidedBy {userId, name} | null`, `createdAt`, `decidedAt | null`,
     `report`(ADR-0011 보고서, 항상 포함).
2. REST(전부 로그인 + 전시 멤버, 쓰기는 CSRF)
   | 메서드·경로 | 누가 | 동작 |
   |---|---|---|
   | `GET /api/exhibitions/{id}/final-layout/requests` | owner·edit·view | 최신순 목록(최대 50). `?status=pending` 필터 |
   | `POST /api/exhibitions/{id}/final-layout/requests {layoutId, message?, includeChat?}` | **edit** | 요청 생성 201. 대기 중 요청은 **시안마다 1개**, 서로 다른 시안은 여러 개 가능. 같은 시안에 또 요청하면 409 `REQUEST_PENDING`, 이미 최종인 시안은 409 `LAYOUT_ALREADY_FINAL` |
   | `POST …/requests/{requestId}/decision {decision, note?, expectedVersion}` | **owner** | `approved`: 최종 시안 확정과 같은 트랜잭션으로 `finalLayoutId` 변경, 전시 `version`+1, 다른 대기 요청은 `superseded`. `rejected`: `note` 필수(1~300, 없으면 422 `DECISION_NOTE_REQUIRED`), `expectedVersion`은 검사하지 않음. 응답 200 `{request, exhibition}` |
   | `DELETE …/requests/{requestId}` | 요청한 본인 | 대기 중일 때만 철회 → `withdrawn`, 200 `{request}` |
3. 규칙
   - 공개 중(`visibility=public`)에는 생성·결정·철회 모두 409 `PUBLIC_LOCKED`(기존 공개 잠금과 같음).
   - 요청 뒤 그 시안의 배치가 바뀌었으면(`layoutVersion` 불일치) 승인은 409 `LAYOUT_CHANGED`(details: `requestedVersion`, `latestVersion`). owner가 바뀐 시안을 보지 않고 승인하는 일을 막는다. 반려는 가능.
   - 이미 결정·철회된 요청에 결정·철회하면 409 `REQUEST_CLOSED`.
   - owner가 기존 `PUT final-layout`으로 직접 확정하면, 대기 중 요청은 모두 `superseded`가 된다(같은 시안이어도). 요청한 시안이 삭제되면 그 시안의 대기 요청이 `superseded`.
   - owner 본인은 요청하지 않는다(403). 바로 확정하면 된다. view는 목록만 본다.
   - 공개 전환 조건은 바뀌지 않는다(확정된 시안 필요).
4. WS: `finalRequest.changed` (서버→전시 전체), payload `{request}` — 생성·결정·철회·superseded 저장 **후** 발행.
   승인으로 최종 시안이 바뀌면 클라이언트는 `GET /api/exhibitions/{id}`로 전시를 다시 읽는다. 재연결 시에는 목록 `GET`을 신뢰한다.
5. 화면(A 담당, 제안)
   - edit 멤버: 시안 탭에 "최종 시안으로 요청"(메시지 입력). 대기 중이면 "승인 대기 중 · 철회" 표시. 반려되면 사유 표시.
   - owner: 전시 상단에 "승인 요청 1건: A안 (요청자) [시안 보기] [승인] [반려]". 반려는 사유 입력 창.
   - 전시 관리 창에 요청 기록(최근 순).

## 제외한 대안
- 작품별 승인 유지: 사용자 결정으로 제외(ADR-0009).
- 전시당 대기 요청 1개 제한: 사용자 결정으로 제외. 여러 시안을 후보로 올려 owner가 보고서를 보고 고른다.
- 요청 없이 edit 멤버에게 확정 권한 부여: 마스터 플랜의 "owner만 최종안" 규칙(§권한)과 충돌.

## 영향 파일/계약 (동의 후)
- `contracts/openapi.yaml`: ADR-0011의 1개와 합쳐 operation 5개 추가(54 → 59), 오류 코드 `REQUEST_PENDING`·`LAYOUT_ALREADY_FINAL`·`LAYOUT_CHANGED`·`REQUEST_CLOSED`·`DECISION_NOTE_REQUIRED`.
- `contracts/domain.schema.json`: `FinalLayoutRequest`·`FinalRequestReport` 추가(30 → 32 types). `contracts/ws.protocol.md`: `finalRequest.changed` 1줄.
- 생성 타입 재생성(직접 편집 없음). fixtures 변경 없음.
- B: 테이블 `final_layout_requests` migration, API·WS·테스트. A: 위 화면과 E2E.

## 마이그레이션 및 호환성
- 추가만 있으므로 기존 클라이언트 영향 없음. 기존 `PUT final-layout`은 그대로 owner 직접 확정에 쓴다.

## 보안/비용/AWS 영향
- 없음(텍스트 300자, 기존 인증·CSRF·권한·공개 잠금 재사용). 요청자 이름은 같은 전시 멤버에게만 보인다.

## 테스트(구현 시)
- 권한: edit 생성 201, view·owner·비멤버 생성 403/404, owner만 결정, 본인만 철회.
- 대기 1개 제한 409, 반려 사유 422, 결정된 요청 재결정 409, 공개 중 409, `LAYOUT_CHANGED` 409, 승인 시 `finalLayoutId`·`version` 변경과 `VERSION_CONFLICT`.
- 직접 확정·시안 삭제 시 `superseded`, WS `finalRequest.changed` 발행, 응답이 계약 스키마와 일치.

## 롤백
- 구현 커밋 revert, migration downgrade(요청 테이블 삭제 — 기록만 사라지고 최종 시안 값은 그대로).

## B 결정 (2026-12-19, 사용자)
1. 대기 중 요청은 여러 개 허용한다(시안마다 1개). 승인 요청은 처음부터 보고서(ADR-0011)와 함께 받는다.
2. 요청 뒤 배치가 바뀌었으면 승인을 막는다(`LAYOUT_CHANGED`).
3. WS 이벤트 이름은 `finalRequest.changed`로 한다.

## A가 확인한 점 (2026-12-19 승인)
- 위 세 결정과 계약(`FinalLayoutRequest`, 경로 4개, WS 1줄)에 동의하는지. 동의는 이 브랜치의 PR 리뷰 승인으로 남긴다.
- 계약 선행 상태라 이 브랜치만으로는 backend `pytest`의 경로 수 검사가 실패한다. 서버 구현 브랜치(`feature/b-final-layout-approval`)에서 통과한다.
