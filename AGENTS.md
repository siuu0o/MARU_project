# MARU 개발 AI 에이전트 공통 지침 — 반드시 읽을 것

## 우선순위와 소스
1. `MARU_MASTER_PLAN_v3.md`(확정 기획/우선순위/좌표 수식)
2. `contracts/openapi.yaml`(REST 경로/JSON 키/응답/상태코드)
3. `contracts/domain.schema.json`(공통 타입·enum·필드)
4. `contracts/ws.protocol.md`(WS 잠금/이벤트/재동기화)
5. 기존 `MARU_React_TypeScript.zip`의 UI 구성과 디자인(코드의 localStorage/데모 수치/데모 로그인은 실제 기술 기준이 아님).

## 무조건 지킬 것
- 단일 DB source-of-truth: 2D/3D 같은 `Placement`, 같은 REST PUT. 새로운 `3dPlacements`, `%` 좌표 저장 등 **금지**.
- 변경 대상과 다른 파트의 API/스키마를 임의 추측/수정 금지. 필드 추가/경로 수정은 `docs/ADR` 합의부터.
- owner/edit/view 권한과 `visibility=public` 서버 잠금, 작품 잠금 TTL과 `expectedVersion`을 프론트에서만 검사하고 끝내지 말 것.
- 외곽 4벽 포함 wall 참조를 전체 layout에서 확인; 참조 중인 wall 이동·삭제 요청 409. 사용자에게 관련 배치 제거 안내.
- S3 bucket public 금지, 키 하드코딩/커밋 금지, AWS 서비스 허용 여부를 Learner Lab 콘솔에서 확인 전 '사용 가능'이라 단정 금지.
- 실제 A* 계산 전에는 기존 `calcStats()` 데모 수치를 실험 결과로 사용 금지. PDF/자동 문서 등 후순위는 핵심 결함 해결보다 우선하지 말 것.
- 계정 미로그인 게스트는 **동의한 유효 visitToken**을 가진 경우에만 공개 확정 scene 접근. 비회원에게 private workspace 절대 노출 금지.
- 프론트 `npm ci && npm run typecheck && npm run build`, 백엔드 `pytest -q` 성공 기록 없이는 완료라 보고하지 말 것.

## 작업 분리
- Agent A 소유: `frontend/src/pages/**`, `frontend/src/features/editor2d/**`, `frontend/src/features/editor3d/**`, 프론트 UI, 3D viewer, websocket client. **backend와 contracts 불변**.
- Agent B 소유: `backend/**`, `infra/**`, `docs/AWS_RUNBOOK.md`, DB migration, S3·AWS 배포, OpenCV·simulation. **frontend와 contracts 불변**.
- 공유 계약(`contracts/**`, `fixtures/**`) 변경은 사람 2명 승인 후 1개 전용 브랜치에서 원자 수정.
- 공통 생성 타입(`frontend/src/lib/api/generated/**`)은 코드생성 결과이며 직접 수정 금지.

## 작업 프롬프트 템플릿
```
작업자/브랜치: [A|B] / feature/a-... 또는 feature/b-...
작업 목표/기능 ID: MXX, AT-XX
수정 허용 파일/폴더: ...
수정 금지: contracts/**, 상대 담당 폴더
요청/응답 계약: contracts/openapi.yaml, domain.schema.json
WS 메시지: contracts/ws.protocol.md
테스트: [정확한 명령과 수용 테스트]
결과 제출: 변경 파일, 실행 결과, 미완료, 계약 변경 필요 제안(있을 때만)
```

## 문제 발생 시
- 라이브러리 설치 충돌: `package-lock.json`과 호환성 문서를 확인, 다른 대형 라이브러리로 즉시 갈아타지 말고 ADR.
- AWS 권한 거절: 실패한 API·서비스·정확한 오류를 기록, 임의 IAM/크리덴셜 생성/확장 요구 금지.
- 예상 구현이 불가능하면 작은 **검증 가능한 대체안**과 계약 영향/릴리스 우선순위를 기록하여 승인 후 적용.
- 버전 충돌/WS 재연결 시 UI 로컬 캐시보다 서버 `GET scene`을 신뢰.
