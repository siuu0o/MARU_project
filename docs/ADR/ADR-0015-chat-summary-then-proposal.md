# ADR-0015: 채팅 내용 요약 후 시안 제안

- 날짜: 2026-12-19
- 제안: A(사용자 요청 "채팅 입력창 왼쪽에 '채팅 내용 요약' 버튼, 요약 뒤 채팅 바로 아래 '시안 제안하기' 링크. 요약 AI는 B가 연결"). 초안 작성 A(Claude).
- 번호: 처음 ADR-0014로 올렸으나 조명 스팟 ADR이 0014를 쓰게 되어 0015로 바꿨다(2026-12-19).
- 상태: **Accepted** — 2026-12-19 A(사용자)와 B(사용자) 둘 다 계약 변경과 서버 구현을 승인했다.
  계약은 `feature/contract-chat-summary`에서 반영했고, 서버는 `feature/b-chat-summary`다. B가 정한 값은 문서 끝 "B 결정 사항".

## 배경 및 현재 동작
- ADR-0011은 edit 멤버가 "최종 시안 승인 요청"을 보낼 때 "팀 채팅도 보고서 요약에 포함"을 고르면, 서버가 보고서를 만들며 채팅을 함께 요약한다.
- 흐름이 **제안하기 → 채팅 요약**이라, 요청을 보내기 전에는 팀이 채팅 요약을 볼 수 없다.
- 사용자 결정(2026-12-19): 기존 제안 기능을 채팅창으로 가져오고, 흐름을 **채팅 요약 → 제안하기**로 바꾼다.
  - 요약은 전시 참여자 모두가 본다.
  - 요약 버튼은 모든 참여자(owner·edit·view)가 쓸 수 있다.
  - "시안 제안하기"는 기존 "최종 시안 승인 요청 보내기" 창을 연다.

## 결정(제안)
1. 새 도메인 타입 `ChatSummary` (전시마다 여러 개, 화면은 가장 최근 1개를 보여 준다)
   - `id`, `exhibitionId`, `status: queued | running | ready | failed`, `source: ai | rule | null`(준비 전 `null`).
   - `summary`(0~1200자), `highlights`(문장 0~5개, 각 200자 이하), `concerns`(같은 형식).
   - `messageCount`, `participantCount`, `upToSeq`(요약에 넣은 마지막 메시지 `seq`).
   - `requestedBy {userId, name}`, `createdAt`, `generatedAt | null`.
   - ADR-0011의 `FinalRequestReport`와 같은 문장 규칙을 쓴다: AI 문장에 숫자가 있으면 버리고 `rule`로 만든다.
2. REST(로그인 + 전시 멤버, 쓰기는 CSRF)
   | 메서드·경로 | 누가 | 동작 |
   |---|---|---|
   | `POST /api/exhibitions/{id}/chat/summaries` | owner·edit·view | 요약 만들기 202 `{summary}`(`queued`). 메시지가 없으면 409 `NO_MESSAGES`. 만드는 중이면 409 `SUMMARY_IN_PROGRESS`. 전시당 하루 횟수 제한(넘으면 429 `SUMMARY_LIMIT`, 값은 B가 정함) |
   | `GET /api/exhibitions/{id}/chat/summaries/latest` | owner·edit·view | 200 `{summary: ChatSummary \| null}` |
3. 시안 제안 연결
   - ADR-0010의 `POST …/final-layout/requests` 본문에 선택 필드 `chatSummaryId`를 더한다.
   - 값이 있으면 서버는 채팅을 다시 외부로 보내지 않고, 그 요약을 보고서의 채팅 부분으로 쓴다. `facts.chat`은 그 요약의 `messageCount`·`participantCount`를 쓴다.
   - `chatSummaryId`가 다른 전시의 것이거나 `ready`가 아니면 409 `SUMMARY_NOT_READY`.
4. 외부 전송과 동의: ADR-0011 §4와 같다.
   - 최근 200개, 합계 8,000자까지 보낸다. 이름은 `멤버1`, `멤버2`로 바꾸고 이메일·URL 모양 문자열은 지운다.
   - 버튼을 누르면 화면이 `CHAT_NOTICE` 고지를 보여 주고, 사용자가 확인해야 요청한다.
5. 실행: ADR-0011 §5와 같은 생성기·worker·제공자(`MARU_REPORT_PROVIDER`)를 쓴다. API 프로세스는 외부 호출을 하지 않는다.
6. WS 이벤트는 추가하지 않는다(ADR-0011 §6과 같은 이유). 화면은 채팅 동기화 주기마다 `GET …/latest`를 읽고, 요약이 `queued`/`running`이면 3초마다 다시 읽는다.
7. 화면(A, 구현 완료 — 서버 연결 대기)
   - 채팅 입력창 왼쪽에 "채팅 내용 요약" 버튼. 메시지가 없거나 요약을 만드는 중이면 비활성.
   - 누르면 고지와 함께 "요약하기 / 취소"를 묻는다.
   - 요약은 채팅 흐름 안 `upToSeq` 메시지 바로 아래에 카드로 보인다: 요약, 좋은 점, 우려, "AI 요약/기본 요약", 요청자·메시지 수.
   - 요약 카드 바로 아래 "시안 제안하기" 링크. 지금 시안을 요청할 수 있는 edit 멤버에게만 보인다(owner는 바로 확정하고 view는 요청할 수 없다, ADR-0010).
   - 링크를 누르면 기존 "최종 시안 승인 요청 보내기" 창이 "팀 채팅도 보고서 요약에 포함"이 켜진 채 열린다. 계약이 바뀌면 `includeChat` 대신 `chatSummaryId`를 보낸다.

## 제외한 대안
- 요청 없이 요약만 따로 보여 주지 않기(현재 방식 유지): 사용자 결정과 다르다.
- 브라우저에서 AI 직접 호출: 키가 노출된다.
- 요약을 요청한 사람에게만 보여 주기: 사용자 결정으로 제외.

## 영향 파일/계약 (동의 후)
- `contracts/openapi.yaml`: operation 2개 추가, `POST …/final-layout/requests` 본문에 `chatSummaryId`, 오류 코드 `NO_MESSAGES`·`SUMMARY_IN_PROGRESS`·`SUMMARY_LIMIT`·`SUMMARY_NOT_READY`.
- `contracts/domain.schema.json`: `ChatSummary` 추가. `contracts/ws.protocol.md` 변경 없음.
- 생성 타입 재생성. fixtures 변경 없음.
- B: 테이블 `chat_summaries` migration, worker 작업, API, 테스트.
- A: `frontend/src/features/chat/summary.ts`의 임시 source를 생성된 operation 호출로 바꾸고, 제안 요청에 `chatSummaryId`를 넣는다.

## 마이그레이션 및 호환성
- 추가만 있다. 서버가 이 API를 내기 전에는 화면의 요약 버튼이 "서버 연결 대기" 안내만 보여 주고 요청을 보내지 않는다.

## 보안/비용/AWS 영향
- ADR-0011과 같다: 비용 0원(무료 등급, 한도 초과 시 `rule`), 새 AWS 서비스 없음, 외부 HTTPS 아웃바운드만 쓴다.
- 채팅은 프롬프트 주입 경로다. AI 출력은 텍스트로만 표시하고(HTML 해석 없음), 검사를 통과한 것만 저장한다.
- 프롬프트와 AI 원문 응답은 로그에 남기지 않는다.

## 테스트(구현 시)
- 권한: 비멤버 404, owner·edit·view 생성 202, CSRF 없으면 403.
- 메시지 0개 409, 만드는 중 409, 한도 429. `latest`는 가장 최근 1개.
- `chatSummaryId`로 만든 승인 요청은 채팅 원문을 다시 보내지 않고(보고서 AI 호출은 1회, 자료는 요약 문장만), `facts.chat`이 요약과 같다. (2026-12-19 A·B 확인)
- 외부 호출은 가짜 제공자로 대체한다. 실제 키는 테스트에 쓰지 않는다.

## 롤백
- `MARU_REPORT_PROVIDER=none`으로 외부 호출 중단(`rule` 요약만). 구현 커밋 revert, migration downgrade(요약 테이블 삭제).

## B 결정 사항 (2026-12-19, 승인 시)
- 하루 횟수 제한: 전시당 **최근 24시간에 20회**(실패한 요약도 센다). 넘으면 429 `SUMMARY_LIMIT`.
- API 형태는 위 제안 그대로. `POST …/chat/summaries`의 본문은 빈 객체 `{}`다.
- `upToSeq`는 요약을 **요청한 시점**의 마지막 메시지 `seq`이고, worker는 그 seq까지의 최근 200개·8,000자만 읽는다.
- 외부 AI가 설정되지 않았거나 실패하면 `source=rule` 기본 요약이 된다. 기본 요약은 내용을 읽지 않고 메시지 수·참여자 수만 말한다(`highlights`·`concerns`는 빈 배열).
- `chatSummaryId`가 있는 승인 요청의 보고서: 채팅 **원문은 읽지도 보내지도 않는다**. 요약이 `source=ai`이면 그 요약 문장(이미 가명·검사를 거친 문장)만 보고서 프롬프트의 채팅 자료로 쓰고, `rule`이면 채팅 자료 없이 만든다. `facts.chat`은 두 경우 모두 그 요약의 `messageCount`·`participantCount`다. `chatSummaryId`는 `includeChat`보다 우선한다.
- 보고서 다시 만들기(`POST …/report`)는 연결된 요약을 그대로 쓴다. `includeChat`을 명시해 보내면 연결을 끊고 그 값대로 만든다.
