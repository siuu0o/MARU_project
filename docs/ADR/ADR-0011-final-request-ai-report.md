# ADR-0011: 최종 시안 승인 요청의 AI 요약 보고서

- 날짜: 2026-12-19
- 제안: B(사용자 요청 "최종 시안 승인 요청에 AI 요약 보고서를 붙여 owner가 보고 승인/반려", "서비스용 LLM은 무료"). 초안 작성 B(Claude).
- 상태: **B 승인, A 승인 대기** — B(사용자)가 2026-12-19에 "승인 요청을 처음부터 전자 보고서로 받는다"고 결정하고 선행 구현을 지시했다.
  계약은 ADR-0010과 같은 브랜치(`feature/contract-final-layout-approval`)에서 함께 수정했다. A 승인 전에는 통합 브랜치에 병합하지 않는다.

## 배경 및 현재 동작
- ADR-0010(Proposed)은 edit 멤버가 최종 시안을 요청하고 owner가 승인/반려하는 절차를 만든다.
- owner가 판단할 근거(시뮬레이션 지표, 작품별 방문율, 실제 관람 비교, 팀 채팅)는 분석 탭과 채팅에 흩어져 있다.
- 분석 탭의 결론 문장은 프론트 규칙(`frontend/src/features/analysis/comparison.ts`)이 만들고, 서버에는 문장 생성 기능이 없다.

## 결정(제안)
1. 새 도메인 타입 `FinalRequestReport` (요청 1건당 1개, 다시 만들면 덮어씀). `FinalLayoutRequest.report`에 항상 들어 있다.
   - `status: queued | running | ready | failed`, `source: ai | rule | null`(준비 전 `null`),
     `summary`(0~1200자), `highlights`(문장 0~5개, 각 200자 이하), `concerns`(같은 형식),
     `facts`(서버 계산값, 아래 3번), `includedChat: boolean`, `generatedAt | null`.
   - `source=rule`은 AI를 쓰지 않았거나 실패해서 서버 규칙 문장으로 만든 보고서다. 화면에 "AI 요약" / "기본 요약"으로 구분해 표시한다.
2. REST(로그인 + 전시 멤버, 쓰기는 CSRF)
   | 메서드·경로 | 누가 | 동작 |
   |---|---|---|
   | `POST /api/exhibitions/{id}/final-layout/requests/{requestId}/report {includeChat?}` | 요청자·owner | 다시 만들기 202 `{request}`(보고서 `queued`). 대기 중 요청만 가능(아니면 409 `REQUEST_CLOSED`). 만드는 중이면 409 `REPORT_IN_PROGRESS`. 요청당 최대 3회(넘으면 429 `REPORT_LIMIT`) |
   - 보고서 읽기는 따로 두지 않는다. ADR-0010의 목록 `GET`이 요청마다 `report`를 돌려준다.
   - ADR-0010의 `POST …/requests` 본문에 선택 필드 `includeChat`(기본 `false`)이 있다. 요청이 만들어지면 서버가 보고서를 자동으로 `queued`에 넣는다.
3. `facts` — 화면의 숫자는 전부 여기서 나온다
   - `placementCount`: 시안에 배치된 작품 수.
   - `simulation`: 그 시안의 **요청 시점 배치 버전**으로 끝난 최신 run의 `runId`, 엔진 버전, 관람객 수, 반복 수, 평균 이동거리·이동 시간·혼잡 대기, 작품별 방문율·평균 관람 시간(방문율 내림차순). 없으면 `null`.
   - `observation`: 이 시안의 동의 관람 기록 집계(세션 수, 작품 관람 횟수, 평균 관람 시간). 세션이 없으면 `null`.
   - `chat`: 요약에 쓴 메시지 수와 참여자 수. `includeChat=false`면 `null`.
   - **AI는 문장만 쓴다.** 프롬프트에 숫자를 쓰지 말라고 지시한다. AI 문장에 숫자가 하나라도 있으면(전시·시안·작품 이름 안의 숫자는 제외) 그 응답을 버리고 `rule`로 만든다.
4. 외부로 나가는 데이터와 동의
   - 관람객 데이터는 **집계값만** 보낸다. 개별 동선·세션 ID·visitToken은 보내지 않는다.
   - 채팅은 `includeChat=true`일 때만 보낸다: 최근 200개, 합계 8,000자까지. 이름·userId는 `멤버1`, `멤버2`로 바꾸고 이메일·URL 모양 문자열은 지운다.
   - 요청 창에 고지와 체크박스: "채팅 내용을 외부 AI 서비스(Google)에 보내 요약합니다. 무료 등급에서는 보낸 내용이 서비스 개선에 쓰이고 사람이 검토할 수 있습니다." 기본 꺼짐.
   - 전시 이름·시안 이름·작품 제목은 보낸다(요약에 필요). 작품 이미지·도면은 보내지 않는다.
5. 제공자와 실행
   - 생성기 인터페이스 1개(`generate(facts, chat) -> {summary, highlights, concerns}`) 뒤에 제공자를 둔다.
     `MARU_REPORT_PROVIDER = none | gemini`(기본 `none` → 항상 `rule`), `MARU_REPORT_MODEL`, `MARU_REPORT_API_KEY`. Groq는 인터페이스만 열어 두고 이번에 구현하지 않는다.
     키는 EC2 `/etc/maru/maru.env`에만 둔다. 저장소·로그·응답에 넣지 않는다.
   - 기존 `maru-worker`가 `final_request_reports`의 `queued` 행을 시뮬레이션 run과 같은 방식으로 가져가 실행한다. API 프로세스는 외부 호출을 하지 않는다.
   - 외부 호출: 제한 시간 20초, 재시도 1회, 응답은 JSON 스키마로 검증. 시간 초과·429·검증 실패·키 없음은 모두 `rule`로 완료한다(`status=ready`, `source=rule`).
     `failed`는 서버 내부 오류뿐이다.
   - **승인/반려는 보고서 상태와 무관하게 언제나 가능하다.**
   - 1순위 Gemini API 무료 등급(Flash 계열), 예비 Groq 무료 등급. Bedrock은 Learner Lab에서 호출을 확인하기 전에는 후보에 넣지 않는다.
6. WS 이벤트는 추가하지 않는다. worker는 API와 다른 프로세스라 WS로 방송할 수 없다. 보고서가 `queued`/`running`인 동안 클라이언트가 목록 `GET`을 몇 초 간격으로 다시 읽는다(시뮬레이션 진행률과 같은 방식).
7. 화면(A 담당, 제안)
   - owner 승인 창에 보고서 패널: 요약, 좋은 점, 우려, 숫자 표(`facts`), "AI 요약/기본 요약" 표시, 만드는 중 표시.
   - 요청 창에 4번의 고지·체크박스. 요청자·owner에게 "다시 만들기" 버튼.

## 2026-12-19 확인한 무료 등급 조건
- Gemini API 추가 약관(보관본 2025-10-07 기준): 무료(Unpaid) 사용분은 입력·출력이 Google 제품 개선에 쓰이고 사람이 검토할 수 있다. **민감·기밀·개인정보를 무료 등급에 보내지 말라**고 적혀 있다. 결제 계정을 연결하면 유료 조건이 적용된다.
- EEA·스위스·영국 사용자에게 제공하는 서비스는 유료 등급만 쓸 수 있다. 이 과제는 국내 시연 범위다.
- 무료 한도는 공식 표가 고정돼 있지 않고 AI Studio에서 확인해야 한다. 외부 글들은 Flash 기준 분당 5~15회, 하루 20회 수준까지 다르게 적고 있다. 그래서 요청당 3회 제한과 `rule` 대체를 둔다.
- 위 내용은 보관본과 2차 자료로 확인했다. **구현 직전에 현재 약관 페이지와 AI Studio 한도 화면을 다시 확인한다.**

## 제외한 대안
- API 요청 안에서 바로 AI 호출: 20초까지 걸리고 실패가 요청 생성 실패로 이어진다.
- EC2에 모델 설치(Ollama): 인스턴스 사양 부족.
- 프론트에서 AI 직접 호출: 키가 브라우저에 노출된다.
- AI가 숫자까지 쓰게 하기: 틀린 수치가 승인 근거가 될 수 있다.
- 채팅을 항상 전송: 무료 등급 약관(개인정보 전송 금지 권고)과 맞지 않는다.

## 영향 파일/계약 (동의 후)
- `contracts/openapi.yaml`: operation 1개 추가(ADR-0010의 4개와 합쳐 54 → 59), `POST …/requests` 본문에 `includeChat`, 오류 코드 `REPORT_LIMIT`·`REPORT_IN_PROGRESS`.
- `contracts/domain.schema.json`: `FinalRequestReport` 추가(ADR-0010과 합쳐 30 → 32 types). `contracts/ws.protocol.md` 변경 없음.
- 생성 타입 재생성. fixtures 변경 없음.
- B: 테이블 `final_request_reports` migration, 생성기·규칙 문장·worker 작업·API·WS·테스트, `docs/AWS_RUNBOOK.md`에 env 3개. A: 7번 화면과 E2E.

## 마이그레이션 및 호환성
- 추가만 있다. `MARU_REPORT_PROVIDER`를 설정하지 않으면 외부 호출 없이 `rule` 보고서만 만든다.

## 보안/비용/AWS 영향
- 비용 0원(무료 등급, 한도 초과 시 `rule`). 새 AWS 서비스 없음. EC2에서 외부 HTTPS(443) 아웃바운드만 쓴다.
- 채팅·작품 제목은 프롬프트 주입 경로다. AI 출력은 텍스트로만 표시하고(HTML 해석 없음), 길이·스키마·숫자 검사를 통과한 것만 저장한다. AI 출력으로 서버 동작을 정하지 않는다.
- 프롬프트와 AI 원문 응답은 로그에 남기지 않는다(길이·소요 시간·결과 종류만).

## 테스트(구현 시)
- 외부 호출은 가짜 제공자로 대체한다. 실제 키는 테스트에 쓰지 않는다.
- 요청 생성 시 자동 `queued`, worker 처리 후 `ready`, 응답이 계약 스키마와 일치.
- 시간 초과·429·잘못된 JSON·문장 안의 숫자 → `source=rule`. 제공자 `none` → 외부 호출 0회.
- `includeChat=false`면 프롬프트에 채팅 없음. `true`면 이름·이메일이 프롬프트에 없음. 개별 관람 세션 데이터 없음.
- 권한: 비멤버 404, view는 `POST` 403, 3회 초과 429, 닫힌 요청 409. 보고서가 `queued`여도 승인 가능.

## 롤백
- `MARU_REPORT_PROVIDER=none`으로 즉시 외부 호출 중단. 구현 커밋 revert, migration downgrade(보고서 테이블 삭제 — 승인 요청 기록은 그대로).

## B 결정 (2026-12-19, 사용자)
- 승인 요청은 처음부터 보고서와 함께 받는다(요청 생성 시 자동 생성, `FinalLayoutRequest.report`).
- 나머지(채팅 전송은 요청마다 선택·기본 꺼짐, 보고서 대상은 요청한 시안 1개, 다시 만들기 3회)는 초안대로 진행한다. 여러 시안을 비교하려면 시안마다 요청을 올린다.

## A가 확인할 점
- `FinalRequestReport` 형식과 7번 화면 제안, 채팅 전송 고지 문구.
- 보고서 완료를 WS 대신 목록 `GET` 재조회로 확인하는 방식.
