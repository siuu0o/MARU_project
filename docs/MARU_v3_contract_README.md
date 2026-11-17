# MARU 공통 계약 패키지 v3.0

두 명의 개발자가 서로 다른 AI 모델을 사용하여 개발할 때 제공하는 **동일한 사전 합의 자료**입니다. **v3 계약 파일은 설계·인터페이스·테스트 자산**이며, `reference/`에는 원본 UI 소스와 v2 문서의 읽기 전용 복사본을 함께 포함합니다. 완성된 서비스 구현물이 아닙니다.

## 읽기 순서
1. `MARU_MASTER_PLAN_v3.md`: 사용자 확정 결정, 기능별 구현 절차, 아키텍처/일정/검수.
2. `AGENTS.md`: 프론트/백엔드 AI의 수정 권한과 PR 규칙.
3. `contracts/domain.schema.json`: 공통 좌표/벽/문/배치 DTO, JSON Schema draft 2020-12.
4. `contracts/openapi.yaml`: 47 REST operation의 OpenAPI 3.1 계약.
5. `contracts/ws.protocol.md`: 실시간 잠금/미리보기/commit/재접속 규칙.
6. `fixtures/`: 최소 합성 도면·작품·GLB·Scene JSON. 서비스 개발 전에 테스트할 때 사용.
7. `docs/AWS_RUNBOOK.md`: Learner Lab 권한 확인/EC2·S3/배포/중지·복구.
8. `docs/LOCAL_DEVELOPMENT.md`: 두 사람의 로컬 실행 및 fixture/mock 기반 착수 방법.
9. `tools/check_contracts.py` 및 `requirements-contract.txt`: 계약과 fixture 정적 검증 스크립트.
10. `reference/ORIGINAL_FRONTEND_READONLY/`: 업로드한 React ZIP의 **실제 소스**(읽기 전용). `reference/*_REFERENCE.md`: 기존 v2/원기획 자료. v3와 충돌하면 v3 기준 적용.

## 개발 시작 체크리스트
- [ ] `reference/ORIGINAL_FRONTEND_READONLY/`의 코드를 실제 저장소 `frontend/`로 복사하고 **기존 UI 스크린샷 보존**. 원본 경로는 수정 금지.
- [ ] 두 사람 모두 같은 커밋/같은 이 계약 버전을 사용.
- [ ] npm/Python 설치 성공 버전·환경을 lockfile에 남김.
- [ ] `domain.schema.json`으로 `fixtures/scene.json` 검증 성공.
- [ ] 백엔드는 OpenAPI와 동일 경로 구현; 프론트는 fixture 기반 mock으로 선개발.
- [ ] AWS 권한 실측과 HTTPS 외부 협업 2기기 테스트 성공.

## 구조 수정
계약 변경은 반드시 `docs/ADR/`에 결정과 DB migration·테스트 영향을 기록한 뒤 두 사람 합의. AI가 독단으로 OpenAPI나 JSON Schema를 바꾸면 병렬 개발의 전제가 깨집니다.

**중요:** 2026-11-11 현재 이 패키지는 기술 설계 베이스라인입니다. 서버 코드 구현, AWS 접근권한 확인, 성능 목표 달성 및 보안 검증을 대신하지 않습니다.
