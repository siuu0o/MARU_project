# A 안내 — P2 서버 준비 완료 (ADR-0005, ADR-0006)

작성: B, 2026-11-29. 기준 브랜치 **`feature/b-p2-server`** (A의 `feature/a-p2-ui` 통합 + PDF + P2 계약·서버).
계약 54 ops / domain 28 types, 생성 타입은 생성기로 재생성 완료. 규칙 상세는 [ADR-0006](ADR/ADR-0006-p2-server-support.md).

## 연결할 것

| 기능 | 호출 (generated operationId) | 화면에서 할 일 |
|---|---|---|
| 서버 PDF | `<a href="/api/layouts/{id}/report.pdf?runId=…" download>` (`get_api_layouts_id_report_pdf`) | 기존 인쇄용 보고서 옆에 "서버 PDF 다운로드". runId 없으면 평면도·배치표만. 409 `RESULTS_NOT_READY` 처리 |
| 채팅 | `get_api_exhibitions_id_chat_messages` (`afterSeq`, `limit≤100`), `post_api_exhibitions_id_chat_messages` `{body}` | 전시 화면 채팅 패널. WS `chat.message {message}` 수신 시 추가(이미 있는 seq면 무시). **재연결 후 마지막 seq로 GET** 해 누락 보충 |
| 승인·반려 | `post_api_exhibitions_id_artworks_artworkid_review` `{decision, note?}` | `Artwork.reviewStatus/reviewNote` 표시(대기·승인·반려 배지, 반려 사유). 버튼은 **전시 소유자에게만**. 반려는 사유 필수(422 `REVIEW_NOTE_REQUIRED`). WS `artwork.reviewed` 수신 시 작품 목록 갱신 |
| 승인 영향 | — | 배치 저장 409 `ARTWORK_REJECTED`(반려 작품 새 배치), 공개 전환 409 `ARTWORK_NOT_APPROVED`(`details.artworkIds`) 안내 문구 |
| 영상 작품 | 업로드 `mimeType: "video/mp4"`, `.mp4`, ≤30 MiB → 작품 `kind: "video"` | 작품 등록에 영상 선택. 3D는 벽면에 `<video>` 텍스처(read-url 만료 시 재발급), 2D는 회화와 같은 벽 마커. 관람 로그는 기존 view_start/end |
| 조명 저장 | `get_api_layouts_id_lighting`, `put_api_layouts_id_lighting` `{expectedVersion, lighting}` | `Lighting.tsx` 미리보기 값을 그대로 저장. 필드 매핑: ambient→`ambientIntensity`, color/intensity/x/y/z→`directional.{color,intensity,xM,yM,zM}`. 409 `VERSION_CONFLICT` 시 GET으로 재동기화. WS `lighting.committed` 수신 시 GET. 관람 scene에도 `scene.lighting`이 들어간다 |

권한 요약: 채팅은 참여자 전원(view 포함). 승인·반려는 owner만. 조명 저장은 owner/edit(공개 중 409). PDF·조명 조회는 view 이상.

## 미제공으로 표시할 것 (ADR-0006)

작품 소유권 이양, 회원 탈퇴·비밀번호 재설정(메일 수단 없음), 전체 군중 궤적, 조각 공중 배치, RDS·ALB·Auto Scaling·CloudFront·Lambda.
기획서 §1.2에 따라 버튼만 두지 말고 "미제공" 상태로 명시.

## B 통합 검사에서 본 A 테스트 결과 (Mac Chrome headless)

`test:e2e:p1`의 **"P2: actual touch movement and look stop on cancellation…"이 2회 연속 실패**(관람 시점 위치가 0.1 m 이상 바뀌지 않음,
`p1.spec.ts:295`). 같은 묶음의 "AT16/17 … anonymous WASD"는 1회 실패 후 재실행 2회 통과(간헐). 서버 요청·로그 검증 부분은 통과했다.
터치 에뮬레이션/프레임 루프 차이로 보이며 A 담당 확인 바람. 나머지 브라우저 묶음은 모두 통과.

P2 서버 적용 후 전체 재실행(`feature/b-p2-server`): fixture 20, auth 3, 2D 3, 3D 4, WS 4, integration 8 통과.
p1은 5 통과·2 실패 — 위 터치 테스트, 그리고 **"P2: … lighting stays local"이 1회 실패**
(`p1.spec.ts:278`, "기본 조명 복원" 직후 `_roots.get(canvas)`가 undefined → `.store` 읽기 오류). 단독 3회 재실행은 모두 통과해 **간헐적**이다.
캔버스 재마운트 직후 R3F root 조회 타이밍으로 보이며, poll 콜백에서 root가 없으면 예외 대신 `undefined`를 돌려주면 재시도된다.
서버 쪽 변경(P2)과 무관함을 확인: A 화면은 아직 조명 API를 호출하지 않으며 테스트의 "쓰기 요청 0건" 단언도 통과 구간이다.
