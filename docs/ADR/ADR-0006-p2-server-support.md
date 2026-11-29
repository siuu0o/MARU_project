# ADR-0006: P2 서버 지원 — 채팅, 작품 승인·반려, 영상 작품, 조명 저장

- 날짜: 2026-11-29
- 제안/승인: A가 `frontend/docs/P2_B_CONTRACT_REQUEST.md`로 B 계약·서버 지원을 요청. 사용자(B)가 회의 중 범위를 결정
  ("PDF + 채팅 + 승인·반려 + 영상 + 조명 저장"). 세부 규칙은 B 설계 — A는 화면 연결 전 이 문서로 확인한다.
- 상태: Accepted (범위), 세부 필드는 A 확인 시 조정 가능(조정 시 이 ADR 갱신 후 계약 재생성)
- 미제공으로 명시(이번 범위 밖): 작품 소유권 이양, 회원 탈퇴·비밀번호 재설정(메일 수단 없음), 전체 군중 궤적 데이터,
  조각 공중 배치, RDS·ALB·Auto Scaling·CloudFront·Lambda.

## 1. 채팅
- `ChatMessage {id, seq, exhibitionId, userId, userName, body(1~1000), createdAt}`. `seq`는 전역 증가 정수(커서).
- `GET /api/exhibitions/{id}/chat/messages?afterSeq=&limit=`(기본 50, 최대 100) → `{items(오름차순), hasMore}`.
  `POST …/chat/messages {body}` → 201. 발신자는 세션으로 서버가 결정, 본문은 앞뒤 공백 제거 후 1자 이상.
- 권한: 전시 참여자(owner/edit/view). 공개 전시에서도 참여자끼리 채팅 가능(편집이 아님). 비참여자 404, 비로그인 401.
- WS `chat.message {message}`를 전시 전체에 방송(REST 저장 성공 후). 재연결하면 마지막 seq로 GET해 누락 복구.
- 전시 삭제 시 메시지도 삭제(FK cascade). 별도 보관 기간 정책은 없음.

## 2. 작품 승인·반려
- `Artwork.reviewStatus`: `pending | approved | rejected`, `reviewNote`(반려 사유). 계약상 선택 필드 — 서버는 항상 채워 보낸다.
  기존 작품은 마이그레이션에서 `approved`(이미 쓰던 데이터가 갑자기 막히지 않게).
- 등록: 전시 소유자가 올린 작품은 `approved`, edit 멤버가 올린 작품은 `pending`.
- `POST …/artworks/{artworkId}/review {decision, note?}`: 전시 소유자만(그 외 403). `rejected`는 note 필수(422).
  공개 중 409 `PUBLIC_LOCKED`. 성공 시 WS `artwork.reviewed`.
- 효과: `pending` 작품도 초안 배치는 가능(기획 작업을 막지 않음). `rejected` 작품은 새로 배치 불가(409 `ARTWORK_REJECTED`).
  **공개 전환은 최종 시안의 모든 배치 작품이 `approved`여야 함**(409 `ARTWORK_NOT_APPROVED`, details에 작품 ID 목록).
  시뮬레이션은 배치된 작품 그대로 계산(기획 검토용). 제목 수정은 상태를 바꾸지 않는다.

## 3. 영상 작품
- `kind: video`, 업로드 `purpose: artwork`, `mimeType: video/mp4`, 확장자 `.mp4`, **최대 30 MiB**(`UploadInit.sizeBytes` 상한 15→30 MiB,
  다른 형식의 목적별 상한은 그대로). complete 때 S3 객체 크기·MIME과 MP4 `ftyp` 박스 서명 검사.
- 배치는 회화처럼 **벽면(`mode: wall`)**. 시뮬레이션·관람 로그에서 벽면 작품과 같은 감상 대상(`view_start/end`).
- 재생 URL은 기존 private S3 presigned read URL(만료 시 재발급). 3D 재생은 A 담당.

## 4. 조명 저장
- `Lighting {ambientIntensity 0~3, directional {color #rrggbb, intensity 0~5, xM -20~20, yM 0.5~20, zM -20~20}}` —
  A의 미리보기(`Lighting.tsx`) 필드·범위와 동일. 기본값도 같다(주변 1.4, 주광 2, #ffffff, (4, 12, 3)).
- 시안 단위. `GET /api/layouts/{id}/lighting` → `{layoutId, version, lighting}`(미저장이면 기본값·version 0).
  `PUT` `{expectedVersion, lighting}` → owner/edit, 공개 중 409, CAS 불일치 409 `VERSION_CONFLICT`. 성공 후 WS `lighting.committed`.
- `Scene.lighting`(선택)으로 편집·관람 scene에 포함. 시안 복제 시 조명도 복사(version 1부터).

## 영향
- 계약: OpenAPI 49→54 ops, domain 25→28 types(ChatMessage, Lighting, LayoutLighting) + Artwork/UploadInit/Scene 필드, WS 이벤트 3개.
  기존 fixture 그대로 유효(추가 필드 모두 선택).
- DB: 마이그레이션 1개(chat_messages, artworks 심사 컬럼, layout_lighting).
- 테스트: 각 기능의 권한·검증·WS·마이그레이션 기본값 + 기존 전체 pytest.
- 롤백: 구현·계약 커밋 revert, Alembic downgrade 1단계, 생성 타입 재생성.
