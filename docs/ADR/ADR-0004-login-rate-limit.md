# ADR-0004: 로그인 실패 횟수 제한(429) 정책

- 날짜: 2026-11-29
- 제안자/승인: B. 사용자(B)가 기준 결정을 위임("최적화되게"). 계약 변경 없음 — `POST /api/auth/login` 429는 v3 계약에 이미 문서화.
  ADR-0001의 "Login 429 정책 미정" 항목을 이 ADR로 닫는다. A 화면 변경 불필요(ApiError `message` 표시).
- 상태: Accepted
- 배경: 계약에 429가 있었지만 서버 구현이 없어 비밀번호 대입이 무제한이었다.
- 결정:
  | 기준 | 값 |
  |---|---|
  | 계정(정규화 이메일: 앞뒤 공백 제거·소문자)별 실패 | 15분 슬라이딩 창에서 5회 → 오래된 실패가 창을 벗어날 때까지 429 |
  | 클라이언트 IP별 실패 | 15분 창에서 20회 → 429 (여러 계정을 돌며 시도하는 password spraying 대응) |
  | 성공 | 해당 계정 실패 기록 삭제 (IP 기록은 유지) |
  | 없는 이메일 | 실패로 똑같이 집계, 응답도 같은 401 → 가입 여부 비노출 |
  | 차단 판단 시점 | 비밀번호 검증 **전** → 차단된 요청은 Argon2 연산 없음, 맞는 비밀번호도 차단 중이면 429 |
  | 응답 | 429 ApiError `RATE_LIMITED`, `details.retryAfterSec`, `Retry-After` 헤더, "N분 후 다시" 메시지 |
  - 근거: OWASP Authentication Cheat Sheet의 계정 잠금/시도 제한 권고와 같은 수준의 보수적 값(소규모 수업 서비스, 정상 사용자가 5회 연속 틀릴 일 드묾, 최대 대기 15분).
- 저장: 프로세스 메모리. API가 설계상 Uvicorn worker 1개라 모든 시도를 한 곳에서 본다. 키 1만 개 상한(오래된 것부터 제거)으로 메모리 고정.
  **재시작 시 초기화**는 수용한 한계(DB 테이블/마이그레이션 불필요).
- 클라이언트 IP: nginx가 `X-Forwarded-For`를 `$remote_addr`로 덮어써 터널 뒤에서는 전원이 `127.0.0.1`로 보였다
  (IP 제한이 전체 차단으로 변질될 위험). `infra/nginx/maru.conf`에서 Cloudflare가 넣는 `Cf-Connecting-IP`가 있으면 그것을,
  없으면 `$remote_addr`를 전달하도록 변경. nginx는 loopback 전용이라 이 헤더는 로컬 터널만 넣을 수 있다.
  Uvicorn은 기존대로 `--proxy-headers --forwarded-allow-ips=127.0.0.1`.
- 제외한 대안: 계정 영구 잠금(서비스 거부 악용), 전역 실패 상한(한 공격자가 전원 차단), CAPTCHA(외부 서비스·A 화면 필요), DB 저장(마이그레이션 대비 이득 작음).
- 영향 파일: `backend/app/rate_limit.py`(신규), `backend/app/api/auth.py`, `backend/app/main.py`(오류 응답에 헤더 전달),
  `infra/nginx/maru.conf`, 테스트 `backend/tests/test_login_rate_limit.py`, `conftest.py`(테스트 간 카운터 초기화).
- 테스트: 계정 5회 후 맞는 비밀번호도 429·Retry-After·계약 응답 검증, 다른 계정 영향 없음, 성공 시 초기화, 없는 이메일 집계·IP 20회 차단,
  슬라이딩 창 만료·메모리 상한, 차단 중 비밀번호 검증 미호출. EC2 실제 터널 경유 확인은 배포 기록 참조.
- 롤백: 해당 커밋 revert, nginx 설정 원복 후 `nginx -t && reload`.
