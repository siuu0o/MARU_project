# MARU

전시 기획팀이 웹에서 전시 공간을 만들고, 작품을 2D·3D로 함께 배치하고, 관람객 동선을 시뮬레이션으로 비교한 뒤, 확정한 전시를 3D로 공개하는 서비스입니다.

Cloud-based Collaborative Exhibition Planning and Simulation Platform — 클라우드 컴퓨팅 과목 팀 프로젝트(2인).

![3D 관람 화면](docs/images/visitor-gallery.png)

## 무엇을 해결하나

| 문제 | MARU의 방법 |
| --- | --- |
| 배치안을 말과 그림으로만 비교한다 | 같은 공간에 A안·B안을 만들고, 같은 조건의 관람객 시뮬레이션으로 수치 비교 |
| 2D 도면과 3D 모습이 따로 논다 | 배치를 미터 좌표 하나로 저장하고 2D·3D가 같은 데이터를 읽고 쓴다 |
| 여러 명이 동시에 고치면 덮어쓴다 | 작품 단위 잠금, 버전 검사, 실시간 동기화 |
| 누가 최종안을 정했는지 흐려진다 | 편집 멤버가 제안하고 관리자가 승인, AI가 근거 보고서 작성 |
| 예측과 실제 관람이 다를 수 있다 | 동의한 관람객의 실제 이동 기록을 모아 예측과 비교 |

## 주요 기능

1. **전시 만들기**: 가로·세로(미터)를 입력하면 외곽 벽 4개와 출입구, 빈 시안이 생깁니다.
2. **공간 구성**: 도면 이미지를 올리면 벽 후보를 자동으로 찾고(OpenCV), 사람이 고쳐서 승인한 벽만 저장합니다. 벽·문을 직접 추가·이동할 수도 있습니다.
3. **작품 등록**: 그림·사진(PNG/JPEG), 3D 조각(GLB), 영상(MP4).
4. **2D·3D 배치**: 그림은 벽에 붙고 조각은 바닥에 놓입니다. 2D에서 옮기면 3D에 그대로 반영됩니다. 시안별 조명도 조절합니다.
5. **실시간 협업**: 초대 링크로 편집·보기 권한을 줍니다. 한 작품은 한 번에 한 명만 잡을 수 있고, 다른 사람 화면에 움직임이 바로 보입니다. 전시 채팅이 있습니다.
6. **시뮬레이션·분석**: 관람객 100명 × 2개 시안 × 10회 반복. 혼잡 지도(히트맵), 이동 거리·시간, 작품별 방문율을 비교하고 움직임을 다시 재생합니다.
7. **최종안 결정**: 채팅을 AI로 요약하고, 시안을 하나 또는 여러 개 제안하면 시안마다 요약 보고서가 만들어집니다. 관리자가 비교해 승인·반려합니다.
8. **공개와 관람**: 확정 시안을 공개하면 비회원도 동의 후 1인칭(WASD)으로 걸어 다니며 봅니다. 작품을 누르면 확대 화면에서 사진은 확대·축소, 조각은 돌려 볼 수 있습니다.
9. **내보내기**: 배치표 CSV/JSON, 서버가 만드는 PDF 보고서.

## 화면

**2D·3D 배치** — 같은 배치를 평면도와 3D에서 함께 봅니다.

![2D 평면도와 3D 전시 편집](docs/images/editor-2d-3d.png)

**시뮬레이션 다시 보기** — A안과 B안의 관람객 움직임과 혼잡을 나란히 비교합니다.

![관람객 이동 재생](docs/images/simulation-replay.png)

**채팅 요약과 시안 제안** — 채팅을 AI로 요약하고, 그 자리에서 최종 시안을 제안합니다.

![전시 채팅 요약과 승인 요청 보내기](docs/images/chat-summary.png)

**최종 시안 승인** — 관리자가 시안별 요약 보고서를 보고 승인하거나 반려합니다.

![최종 시안 승인 요청과 요약 보고서](docs/images/final-request.png)

## 구조

```
브라우저 (React + TypeScript, three.js)
   │  HTTPS / WSS
   ▼
EC2 t3.small (Ubuntu 24.04)
   nginx ──┬─ 화면 파일 (React 빌드)
           ├─ FastAPI (REST API 62개 + WebSocket) ── SQLite (WAL)
           └─ worker (별도 프로세스: 시뮬레이션 → 채팅 요약 → 보고서)
   │                         │
   ▼                         ▼
S3 (비공개 버킷: 작품·도면·결과 파일)     외부 AI 요약 (Gemini)
CloudWatch (로그·서버 지표)
```

| 영역 | 기술 |
| --- | --- |
| 프론트엔드 | React, TypeScript, Vite, react-three-fiber, TanStack Query |
| 백엔드 | Python, FastAPI, SQLAlchemy, Alembic, Pydantic |
| 분석 | OpenCV(벽 인식), A* 길찾기 기반 관람객 시뮬레이션 |
| 테스트 | pytest, Node 테스트 러너, Playwright |

## AWS 사용

AWS Academy Learner Lab 환경에서 배포했습니다.

| 서비스 | 쓰임 |
| --- | --- |
| EC2 | API·worker·nginx를 systemd 서비스로 실행. 재부팅 후 자동으로 올라오고, Stop/Start 뒤에도 데이터가 유지됩니다. |
| S3 | 작품·도면·포스터·시뮬레이션 결과 저장. 공개 차단을 전부 켰고, 브라우저는 10분짜리 임시 주소로만 올리고 받습니다. |
| IAM | Learner Lab의 LabRole만 사용. 키를 새로 만들거나 코드에 넣지 않았습니다. |
| CloudWatch | API·worker 로그와 서버 지표 수집. 로그에는 허용한 항목만 남깁니다(비밀번호·토큰·본문 없음). |
| 보안 그룹 | SSH는 관리자 IP만 허용, 앱 포트는 외부에 열지 않음. |

- Learner Lab은 세션 시간이 정해져 있어 서버를 시연·시험할 때만 켭니다. 고정 주소가 없어 접속 주소는 켤 때마다 바뀝니다.
- 서버 1대 구성입니다. RDS, 로드밸런서, 자동 확장, CloudFront는 범위에 넣지 않았습니다.
- 배포는 매번 같은 순서로 합니다: 서버 파일과 커밋의 해시 대조 → DB 백업 → 기존 파일 보관 → 교체 → 재시작 → 확인 → 배포 기록 작성. 절차는 [docs/AWS_RUNBOOK.md](docs/AWS_RUNBOOK.md)에 있습니다.

## 설계에서 신경 쓴 점

- **계약 먼저**: API, 데이터 타입, WebSocket 규칙을 [contracts/](contracts/)에 먼저 정하고 두 사람이 그 문서에 맞춰 따로 개발했습니다. 바꿀 때는 결정 기록([docs/ADR/](docs/ADR/), ADR-0001~0017)을 쓰고 둘 다 승인했습니다.
- **2D·3D 한 좌표**: 배치는 `Placement` 하나로 저장합니다. 3D 전용 저장소나 퍼센트 좌표를 따로 두지 않습니다.
- **동시 편집 안전장치**: 작품 잠금(20초 유효), 저장할 때 버전 확인(낡은 화면의 저장은 409), 다시 연결되면 서버 값을 다시 읽습니다.
- **벽 보호**: 어떤 시안에서든 작품이 붙어 있는 벽은 옮기거나 지울 수 없습니다(409).
- **시뮬레이션**: 0.5m 격자 A* 길찾기, 0.5초 단위 계산. 같은 시드면 결과가 같습니다. 100명 × 2시안 × 10회 기준 EC2 t3.small에서 약 8.3초입니다.
- **AI와 개인정보**: 외부 AI는 채팅 요약과 보고서에만 씁니다. 보내기 전에 이름을 가명으로 바꾸고, 사용자가 동의했을 때만 보냅니다. AI가 실패하면 규칙 기반 요약으로 대신합니다.
- **관람객 보호**: 비회원은 동의해야 입장하고, 동의를 철회하면 기록이 지워집니다. 비공개 전시는 존재 여부도 알려 주지 않습니다(404).
- **기본 보안**: Argon2 비밀번호, 세션 쿠키와 CSRF 토큰, 로그인 시도 제한, 업로드 파일의 종류·크기·내용 검사.

## 폴더 구성

| 경로 | 내용 |
| --- | --- |
| [frontend/](frontend/) | React 화면, 2D·3D 편집기, 관람 화면, 브라우저 테스트 |
| [backend/](backend/) | FastAPI 서버, DB 변경 이력, 시뮬레이션 worker, 테스트 |
| [contracts/](contracts/) | REST API(`openapi.yaml`), 공통 타입(`domain.schema.json`), WebSocket 규칙(`ws.protocol.md`) |
| [fixtures/](fixtures/) | 두 사람이 같이 쓰는 시험용 도면·작품·장면 데이터 |
| [infra/](infra/) | nginx, systemd, CloudWatch, S3 설정 |
| [docs/](docs/) | 결정 기록(ADR), AWS 운영 절차, 로컬 개발 안내, 테스트 증거 |
| [MARU_MASTER_PLAN_v3.md](MARU_MASTER_PLAN_v3.md) | 기획과 우선순위 |

## 로컬에서 실행하기

Node 24(`.nvmrc`)와 Python 3.12 이상이 필요합니다.

백엔드:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate        # Windows PowerShell: .venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

worker(시뮬레이션·요약·보고서)는 다른 터미널에서:

```bash
cd backend
source .venv/bin/activate
python -m app.simulation.worker
```

프론트엔드:

```bash
cd frontend
npm ci
npm run dev
```

브라우저에서 `http://localhost:5173`을 엽니다. `/api`와 `/ws` 요청은 Vite가 백엔드(8000번 포트)로 넘깁니다.

- 설정을 따로 하지 않으면 DB는 `backend/maru.db`(SQLite) 파일을 씁니다.
- 파일 업로드는 S3 버킷이 필요합니다. `MARU_S3_BUCKET`, `AWS_REGION` 환경 변수와 AWS 자격 증명을 준비해야 합니다. 예시는 [infra/maru.env.example](infra/maru.env.example)에 있습니다.
- AI 요약은 기본값이 꺼짐(`MARU_REPORT_PROVIDER=none`)이고, 이때는 규칙 기반 요약을 씁니다.
- 키와 비밀번호는 저장소에 넣지 않습니다.

## 테스트

```bash
# 백엔드 (저장소 맨 위에서)
PYTHONPATH=backend python -m pytest -q backend

# 계약 검사
python tools/check_contracts.py

# 프론트엔드
cd frontend
npm run typecheck && npm run build
npm test                 # 단위 테스트
npm run test:e2e         # 브라우저 테스트(모의 서버)
```

2026-12-20 최종 코드로 전체를 실행한 결과입니다.

| 검사 | 결과 |
| --- | --- |
| 백엔드 pytest | 272 통과 (2건은 미리 표시해 둔 예상 실패) |
| 계약 검사 | 통과 — API 62개, 타입 33개 |
| 프론트 타입검사·빌드 | 성공 |
| 프론트 단위 테스트 | 54 통과 |
| 브라우저 테스트(모의 서버) | 65 통과 |
| 브라우저 테스트(실제 서버 연동) | 38 통과 |

EC2에서 확인한 기록은 [docs/test-results/](docs/test-results/)에 있습니다.

## 팀과 협업 방식

| 팀원 | 역할 | 담당 |
| --- | --- | --- |
| 김시우 | A | 프론트엔드 화면, 2D·3D 편집기, 관람 화면, WebSocket 클라이언트 |
| 이아림 | B | 백엔드, DB, AWS 배포, 벽 인식, 시뮬레이션 |

- 서로의 폴더는 건드리지 않고, 공유 계약은 두 사람이 모두 승인한 뒤 전용 브랜치에서 바꿨습니다.
- 두 사람 모두 AI 코딩 도구와 함께 개발했고, 공통 규칙은 [AGENTS.md](AGENTS.md)에 있습니다.

## 한계

- 서버 1대, SQLite, API 프로세스 1개라서 여러 서버로 늘리는 구성은 지원하지 않습니다.
- 도메인이 없어 접속 주소가 고정이 아닙니다.
- 전시 소유권 넘기기, 삭제한 전시 복구, 3D 군중 애니메이션은 만들지 않았습니다.
