# REST 계약 검증 기록

2026-11-18, 담당 B. 공통 ZIP과 저장소 기획/AGENTS/contracts/fixtures 바이트 동일 확인.
브랜치 fix/b-rest-contract, 기준 86c84e9. frontend/contracts/fixtures 변경 없음.
`cd backend && <기존 backend/.venv>/bin/pytest -q` → 122 passed, 2 xfailed.

| 계약 항목 | 구현/증거 | 판정 |
|---|---|---|
| OpenAPI 47 operations 양방향 | test_live_route_inventory_is_bidirectional, native get_openapi 사용 | 통과 |
| 모든 요청 body 필수/타입/범위/enum/oneOf/추가 필드, path 제약 | 47개 test_native_request_schema_matches_contract; overlay 사용 안 함 | 통과 |
| 실제 요청 타입 | ContractModel의 캐시된 JSON Schema 검사 후 Pydantic 의미 검증; 숫자 문자열/boolean coercion 차단 테스트 | 검사 범위 통과 |
| 모든 operation 정상 HTTP 응답 | test_api + test_api_workflow + test_rest_contract, REST-operation-evidence.json | 47/47 정상 호출 및 JSON Schema 검사 |
| 오류 응답/인증 | 전체 TestClient.request를 독립 계약 검사로 감쌈; 보호된 모든 operation 무세션 401; CSRF 누락/오류/다른 Origin 403, lock 없는 PUT 423 등 | 실행한 경우 통과; 모든 오류 조합 완전 검증 아님 |
| 작품 PATCH/DELETE | 제목/타 전시/모든 시안 참조409/204/권한/공개잠금/DB불변 | 통과 |
| 전시 null/문 범위/초대 만료/MIME·용량 | 경계값 테스트, 목적별8MiB/GLB15MiB, 의미 검증 오류도 ApiError | 통과 |
| 초대 수락 | 신규·재사용·만료; SQLite aware/naive ORM 동기화 500 수정 | 통과 |
| 보안 문서 | native dependency 확인, published 모든 ref resolve, maruSession·visitorBearer·CSRF·edit lock 헤더 | 통과, optional-session 표현 ADR 참조 |
| finish/revoke | 필수 {}와 Bearer, 누락/추가 본문 거부 | 실행 통과; 계약 422 누락2건 strict xfail |

`app.openapi()`의 response metadata 복사는 문서 제공용이며 그 자체를 실제 구현 증거로 쓰지 않는다.
정상/오류 HTTP 본문은 별도 jsonschema 검증으로 검사한다. 새 operation 누락/추가, 요청 모델 제약 변경,
실제 응답 필드/타입 변경은 각각 다른 검사에서 검출한다.

남은 계약 항목은 ADR-0001(미승인): finish/revoke 422, S3 503, 일부 token/ID 길이,
optional session 문서, login 429 정책. 이 항목을 무시하고 전체 계약 완료를 선언하지 않는다.
프론트 필수 명령 `npm ci && npm run typecheck && npm run build`: npm ci 성공,
Missing script: typecheck로 중단. 별도 npm run build는 성공. 프론트/A 코드 변경 안 함. 통합 완료 아님.

재현: `MARU_CONTRACT_REPORT=/tmp/rest-evidence.json <venv>/bin/pytest -q`.
결과 JSON은 operation별 관찰 상태와 successExercised를 기록한다. 기록되지 않은 상태는 미검증이다.
