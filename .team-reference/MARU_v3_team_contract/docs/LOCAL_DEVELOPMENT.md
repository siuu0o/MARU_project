# MARU 로컬 개발 시작 — 2인·초보 AI 협업용

## 1. 실제 코드와 계약 패키지 구분

- 이 ZIP은 **명세/fixture 및 읽기 전용 원본 코드 패키지**. `reference/ORIGINAL_FRONTEND_READONLY/`의 `App.tsx` 등이 실제 기존 코드다. 별도 협업 저장소 `frontend/`에 복사해서 개발한다. 원본은 수정하지 않는다.
- `reference/ORIGINAL_FRONTEND_READONLY/`의 `App.tsx`/`templates.ts`/`legacy-controller.ts`는 **UI 참조**, 실제 서버/3D/WS 기능을 보장하는 코드가 아니다.
- `contracts/`는 프로젝트 생성 첫날에 repo 루트에 복사하고, 두 명이 동일 커밋을 사용한다.
- **모든 AI 모델에게 `AGENTS.md`를 먼저 전달**한다.

## 2. 개발 환경(고정 전 검증)

- Git, Python 3.12, Node 22.12+ LTS, npm, VS Code.
- React-Konva 호환: React+ReactDOM+react-konva 같은 19.3 계열로 우선 설치 테스트; R3F 9와 React 19 사용. 성공한 의존성 버전을 lockfile에 확정.
- Python `fastapi`, `uvicorn`, `pydantic`, `SQLAlchemy`, `alembic`, `argon2-cffi`, `boto3`, `numpy`, `opencv-python-headless`, `pytest`를 고정된 lockfile로 설치.
- Docker는 **필수 아님**. Mac/Windows 둘 다 각각 Node+Python 가상환경에서 실행 가능해야 함.

## 3. 목표 dev 서버 명령(코드 구현 후)

백엔드 터미널:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate  # Windows PowerShell: .venv\Scripts\Activate.ps1
python -m pip install -r requirements.lock
alembic upgrade head
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

시뮬레이션 worker가 구현되면 다른 터미널에서:

```bash
cd backend
source .venv/bin/activate
python -m app.simulation.worker
```

프론트 터미널:

```bash
cd frontend
npm ci
npm run dev
```

`frontend/vite.config.ts` proxy 제안:

```ts
server: {
  proxy: {
    '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true },
    '/ws': { target: 'ws://127.0.0.1:8000', ws: true }
  }
}
```

Local dev에서는 Vite `localhost:5173`만 열고 모든 API 요청을 `/api/...`로 보낸다. 임의 포트 8000을 인터넷으로 공개하지 않는다.

## 4. Backend가 아직 없는 동안

- 팀원 A는 `fixtures/scene.json`/`scene_B.json`을 받아 React 상태/도형/3D 직접 배치 동작을 개발.
- API mock 응답은 실제 OpenAPI DTO와 동일해야 하며, **mock만 성공한 기능을 완료로 표기하지 않는다**.
- 로그인/실시간 editing은 개발 첫 4일간 mock를 사용 가능. 단, `M09` 통합 게이트에서는 반드시 서로 다른 두 기기에서 실서버로 테스트한다.

## 5. 개발자가 매일 보고할 최소 형식

```text
담당 A/B · 날짜 · 브랜치/커밋
완료 기능 M## / 테스트 AT-##
실행 명령 + 통과 결과
생성/수정 파일 리스트
공통 계약 변경 필요 여부 (있다면 ADR 링크)
막힌 문제 / 다음 팀원의 선행 필요 사항
AWS 사용·비용 변경 사항
```

## 6. 공용 fixtures 사용법

- `floorplan_orthogonal.png`: 벽 인식용, 12m×8m 전시장으로 입력하는 합성 도면. 검출값은 원본 도면 픽셀 좌표에 따라 달라질 수 있으며 저장 전 사람이 보정.
- `artwork_sample.png`: 회화/사진 texture.
- `sculpture_sample.glb`: GLB 로딩/크기 조정/바닥 접지 테스트용 최소 박스 모형(작품 품질 테스트가 아님).
- `scene.json`, `scene_B.json`: 같은 geometry를 공유하면서 작품 배치만 다른 예시.
- `simulation_request.json`: A/B 100명×10반복 JSON 계약.

`contracts/domain.schema.json` 검증 예시:

```python
import json, jsonschema
schema = json.load(open('contracts/domain.schema.json', encoding='utf-8'))
scene = json.load(open('fixtures/scene.json', encoding='utf-8'))
jsonschema.Draft202012Validator(schema).validate(scene)
```

이 예시는 명세 패키지 루트에서 실행. JSON Schema validator 패키지가 없다면 `python -m pip install jsonschema` 후 수행.

## 7. 첫 통합 테스트(모든 개발자가 재현 가능해야 함)

1. 두 사용자 `alice`/`bob` 계정 생성 후, alice가 전시 생성.
2. alice가 bob을 edit로 초대하고 bob이 링크를 수락.
3. alice가 테스트 회화를 wall-north에 2D로 배치, bob의 3D 화면에서 같은 위치 확인.
4. bob이 3D에서 높이/크기 수정, alice 2D 우측 inspector에서 즉시 새 수치 확인.
5. 양쪽이 같은 작품을 동시에 드래그하면 한쪽만 저장, 다른 쪽 잠금 안내.
6. 작품이 남아 있는 벽 이동/삭제 API는 409, 어느 시안에도 배치가 없게 제거하면 변경 성공.
7. 새로고침 후 데이터가 살아 있고 S3 텍스처/GLB가 다시 렌더링.
8. 통합 게이트 통과 시에만 기능을 완료 표시.
