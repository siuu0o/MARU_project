# ADR-0001 — v3 계약 검증에서 확인한 공백 (제안, 미승인)

날짜: 2026-11-18. 계약 버전: v3.0 유지. 승인: A 미확인 / B 미확인.
공유 contracts/fixtures 파일은 변경하지 않았다. 아래 항목은 완료 판정에서 제외한다.

- `finish`/`revoke`: 필수 `{}` body를 정의하지만 malformed/누락 body에 대한 422 응답이 없다. 실제 서버는 422 ApiError를 반환해야 하므로 두 operation에 해당 오류 문서 추가 제안. 테스트는 본문 거부와 ApiError shape를 검사하고, 별도 strict xfail로 문서 누락을 계속 노출한다.
- S3 연동 upload/read-url/analyze: 실제 503 장애 응답이 계약에 없다. 장애를 다른 성공 상태로 바꾸지 않는다. 운영 오류 문서 추가 제안. DB migration 영향 없음.
- `/auth/csrf`는 session 없으면 문서상 401이나 security 선언이 없다. 공개/내 전시 혼합 조회는 optional cookie임을 명시할 필요가 있다. 인증 요구를 제거하지 않는다.
- `inviteToken`, artwork `assetId`, final `layoutId`, floorplan `assetId` 등 일부 입력 문자열에는 길이 제한이 없다. 모든 ID에 임의로 80자를 적용하지 않는다. 제한 추가 시 A client/generated types 및 boundary tests 영향 검토 후 공동 승인 필요.
- Login 429는 문서화되어 있으나 rate limit 정책/저장소/threshold가 정해지지 않았다. 임의 threshold를 도입하지 않고 합의 필요 항목으로 남긴다.

제안 적용 절차: 두 사람이 승인 → 전용 계약 브랜치 → contracts와 필요한 fixture/type/test 원자 변경. 기존 API 경로/필드 추가 제안 없음.
