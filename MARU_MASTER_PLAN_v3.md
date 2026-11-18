# MARU 공통 개발 기준서 v3.0 — 2인·다중 AI 병렬 구현 계약

> 2026-11-11 · 상태: **사용자 의사결정 확정 + 기술 기준선 제안 고정(Frozen baseline)** · 기준 기간: 남은 2~3주  
> 목적: 개발자/AI가 **이 저장소의 동일한 계약**에 맞추어 독립 구현하고 합칠 수 있게 한다. 이 문서 단독으로도 목표·흐름·구현·검수 기준을 설명하지만, 기계 검증용 상세 인터페이스는 `contracts/`의 파일이 우선한다.

## 0. 읽는 순서와 근거·충돌 해결

1. **확정된 제품 결정(변경 금지):** 사용자와 1~3차 질문을 통해 결정한 사항은 §1에 기록. 추가 결정: 일반 관람객은 로그인 불필요·동의 필수; 작품이 배치된 벽은 수정/삭제/문 변경 불가(먼저 관련 작품 배치 제거); A/B 시안은 **공통 벽·문 구조** 사용.
2. **API의 단일 진실:** `contracts/openapi.yaml`의 경로·메서드·입력/출력·오류 코드. 본문 예시는 이해를 돕기 위한 설명이며 서로 다르면 OpenAPI가 우선.
3. **도메인의 단일 진실:** `contracts/domain.schema.json`의 JSON Schema + §5 좌표 불변식. 타입은 이 스키마에서 생성하거나 정확히 상응하도록 검증한다.
4. **WebSocket의 단일 진실:** `contracts/ws.protocol.md`; REST의 성공 저장 완료가 최종 판정이다.
5. **작업 권한:** `AGENTS.md`, 작업별 소유 경로와 PR 게이트. 새로운 AI에는 `README.md`→본 문서→`AGENTS.md`→contracts 순서로 제공한다.
6. **자료 구분:** [C] ZIP의 현재 코드에서 확인된 사실, [P] 선행 기획/SRS, [U] 사용자 확정, [D] 이 문서가 고정한 구현 제안. [D]를 변경하려면 §16 ADR과 계약 테스트를 수정해야 한다.
7. **선행 자료:** `MARU_React_TypeScript.zip`, `MARU_요구사항명세서_코드중심_v2.md`, `MARU_상세개발계획서_v2.md`, `MARU_최종기획서_4주개발계획.md`. **v3에서 충돌이 명시된 항목은 v3이 우선한다.**

## 1. 확정 범위와 우선순위

### 1.1 사용자 결정 [U]

| 주제 | 확정 |
|---|---|
| 대상/기간 | 전원 개발 참여 2명, 남은 2~3주, LLM 기반 개발 경험/기초 컴공 지식 |
| UI | 현재 React 데모의 디자인과 사용자 이동 흐름을 보존하면서 내부를 실제 React/서버로 교체 |
| 전시 | 직사각형 공간, 수평·수직 벽 이미지 인식 및 수동 추가/삭제/이동, 가로·세로 실측 입력, 출입구 지정 |
| 시안 | 동일 전시의 벽/문/공간 공유, 시안마다 작품 배치만 독립 |
| 2D | 도면·벽·문·작품 수정; 실제 미터 좌표 기준 |
| 3D | 작품을 **직접 추가·이동·회전·크기·높이** 편집; 회화/사진은 벽에 자동 부착, GLB 조각은 바닥 배치 |
| 관람 | 편집자는 자유 시점, 관람객은 WASD 1인칭, **비회원·명시 동의 후 입장**; 미동의 입장 불가 |
| 협업 | 사용자별 권한, 작품 단위 잠금, 실시간 편집 동기화 필수; 채팅 후순위 |
| 로그인 | 이메일·비밀번호 가입, 사용자가 링크를 복사해 전시 참여자를 초대 |
| 실험 | 확률 기반 관람객/A*/반복·A/B 히트맵; 우선 검증 목표 **100명 × 2시안 × 10반복** |
| AWS | **한 명의 Learner Lab**에 통합 배포; 두 명은 로컬 개발; EC2/S3/IAM/CloudWatch 우선, 허용 시 보조 서비스 |
| 운영 | 시연·테스트할 때만 기동, 도메인 없음; 임시 HTTPS 접근 검토 |
| 일정 위험 | **2D·3D 편집 + 실시간 협업 완성 우선**. 자동 인식·시뮬레이션·분석은 목표로 유지하나 일정상 후순위 |
| 벽 수정 보호 | 벽에 연결된 배치가 **단 한 시안에라도** 남아 있으면 그 벽의 이동·크기 변경·삭제는 409로 거절. 제거는 `placement`만 대상, 작품 원본은 유지 |
| 테스트 파일 | 보유 없음 → 본 패키지의 생성형 고정 fixture 사용 |

### 1.2 릴리스 우선순위 (기능 삭제와 지연을 구분)

- **P0 / 시연이 성립하는 핵심 경로:** 가입/로그인/초대 링크/권한, 전시 생성과 수동 공간 구성, 이미지+GLB 업로드, A/B 시안 CRUD, 작품의 2D·3D 직접 편집, 동일 좌표 저장, 두 브라우저 실시간 편집·잠금, EC2/S3 배포, 안전한 HTTPS, 재시작 후 저장 유지.
- **P1 / 목표를 유지하되 P0가 안정화된 후:** 도면 자동 벽선 인식 및 보정, 100명×2안×10반복 Python 시뮬레이션(이동 경로·히트맵·결과 비교), 비회원 동의 3D 관람과 익명 위치 수집, 관측/예측 비교, CSV·JSON 출력, CloudWatch 에이전트 로그(권한 확인 후).
- **P2 / 일정 지연 시 이월:** 채팅, 작품별 승인·반려/소유권 이양 UI 완성, 영상 작품, 조명 고급 편집, A/B/C 3안 고정 비교, 군중의 3D 애니메이션, PDF 자동 보고서, Lambda·RDS·ALB·Auto Scaling·CloudFront. 기존 SRS의 P0를 자동으로 구현 완료로 취급하지 않는다.
- **출시 판정:** 기능별 완료 여부는 §14의 증거로 판단. 미구현 P1/P2는 버튼만 남겨 가짜 수치를 보여주는 대신 **명시적 미제공 상태**로 표시. 데모 `calcStats()` 결과를 실제 계산 결과로 표시하는 것은 금지.

## 2. 현재 코드 베이스 진단 [C] 및 마이그레이션

- ZIP 내 `MARU_React/package.json`: `react`/`react-dom` `^19.1.0`, Vite `^7.1.0`, TS `^5.9.3`; **lockfile 없음**. 버전은 현재 범위 선언이지 설치 버전 확정이 아님.
- `src/App.tsx`: 템플릿을 `dangerouslySetInnerHTML`로 마운트한 다음 `legacy-controller.ts` 임포트. 실제 React 상태 기반 기능 분리 전 단계.
- `src/types.ts`: `%` 단위 `ArtworkPlacement {x,y,w,h,rot}`; 시안별 작품이 중복 삽입된 로컬 모델. **마이그레이션 시 `Artwork`와 `Placement`를 분리**한다.
- `legacy-controller.ts`: `localStorage('maru-demo-v2')`, 이메일 문자열 기반 데모 로그인, 2D UI 조작, Canvas `extractAxisWalls`, `calcStats` 데모 수치, CSS 이미지 기반 갤러리 뷰. 실제 서버 인증/3D 씬/WS/A* 엔진은 확인되지 않음.
- `templates.ts`의 화면/모달과 `styles.css`의 디자인 토큰을 UI 기준으로 재사용하되 `legacy-controller.ts`의 직접 DOM 관리 및 `@ts-nocheck`는 기능별 제거.
- **마이그레이션 순서:** (1) 현재 화면 캡처/사용자 흐름 테스트 작성 → (2) Auth/AppShell, API client → (3) 전시·시안 DTO → (4) 2D 편집기 → (5) 3D R3F → (6) WS 동기화 → (7) 시뮬레이션/관람. 한 화면을 바꿀 때 해당 레거시 이벤트 핸들러를 제거하여 이중 동작 방지.

## 3. 기술 스택과 실행 아키텍처 [D]

| 레이어 | 통일 기술 | 배제/사유 |
|---|---|---|
| 프론트 | React 19.x + TypeScript + Vite + React Router + TanStack Query | UI의 DOM 직접 조작과 `localStorage`를 공용 데이터 원천으로 사용하지 않음 |
| 2D | Konva + react-konva, 선택/드래그/벽점·도어 핸들 | 2D UI 안에서 독자 저장 구조 금지 |
| 3D | Three.js + `@react-three/fiber` 9.x + Drei (선택적으로 TransformControls) | 런타임에 AI 3D 생성/API 호출 불필요 |
| 상태 | 서버 Query cache + 편집 중 로컬 draft + WS 이벤트 버전 갱신 | 서버 데이터는 최종 성공 REST 응답이 기준 |
| 백엔드 | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic | 인증/충돌/파일 검증의 유일한 책임 주체 |
| 도면 분석 | OpenCV(`opencv-python-headless`), NumPy, 수평·수직 Hough/morphology | 원본 비트맵 자동 3D 신뢰성 주장 금지 |
| 시뮬레이션 | Python+NumPy+`heapq` A*, EC2 내 독립 worker 프로세스 | 계산으로 FastAPI 이벤트 루프 차단 금지 |
| DB | SQLite WAL, 단일 EC2 영속 EBS | Redis/RDS를 필수로 두지 않음 |
| 파일 | private Amazon S3 + presigned PUT/GET | 웹 브라우저에 AWS 접근키 절대 제공 금지 |
| 서버 | 단일 EC2 Ubuntu, Nginx, Uvicorn **1 worker**, 별도 simulation worker, systemd | 다중 worker 시 인메모리 WS 브로드캐스트 분산 문제 방지 |
| 운영 | AWS SG·임시 IAM 역할 확인, EC2 모니터링/가능 시 CloudWatch Agent | IAM 사용자/키 직접 생성 가정 금지 |

**프론트 의존성 호환성:** 2026년 공식 문서에서 React Konva 19.3은 React DOM 19.3 이상을 요구하며, R3F 9는 React 19에 대응한다. [D] Node 22.12+ 환경에서 React/ReactDOM/ReactKonva를 함께 19.3 계열로 맞추는 것을 우선 시도한다. `npm install` 후 실제 통과한 **정확한 버전**을 `package-lock.json`에 저장하고 `npm ci`만 배포에 사용한다. 임의로 `latest`를 재설치하거나 구버전과 혼합하지 않는다. 첫 설치가 실패하면 ADR로 고정 버전을 조정한다.

```text
브라우저(HTTPS/WSS)
  └─ Nginx on EC2 (:80 내부 origin, 외부 접근 방법 §12)
      ├─ /                    → frontend/dist 정적 파일
      ├─ /api/*               → localhost:8000 FastAPI (단일 프로세스)
      └─ /ws/*                → localhost:8000 FastAPI WebSocket Upgrade
FastAPI ├─ SQLite (EBS 영속 데이터) ├─ boto3 → private S3
        └─ DB에 simulation_jobs 생성 → 독립 Python Worker → SQLite + S3 JSON
EC2     └─ (권한 허용 시) CloudWatch metrics/logs, IAM instance role
```

**API 기본 URL:** `http://localhost:5173/api`(Vite dev proxy로 실제 8000 전달), 배포는 같은 origin의 `/api`; WS는 현재 페이지 origin을 기준으로 `ws/wss`로 전환해 `/ws/exhibitions/{id}` 연결. **하드코딩한 IP·터널 도메인 금지.** CORS는 프론트→API same-origin으로 최소화. S3 presigned PUT에 대해서는 허용된 HTTP 메서드/헤더와 CORS를 별도 구성한다.

## 4. 저장소 구조와 팀 경계

```text
maru/
├── README.md                     # 실행·환경별 시작 절차
├── AGENTS.md                     # 모든 AI 작업 규칙
├── frontend/
│   ├── src/app,src/pages,src/components,src/features/
│   ├── src/features/editor2d/    # 팀원 A 소유
│   ├── src/features/editor3d/    # 팀원 A 소유
│   ├── src/features/auth/        # A: UI, B: API 계약 승인
│   ├── src/lib/api/              # 계약 생성 코드, 직접 편집 금지
│   └── package-lock.json
├── backend/
│   ├── app/api,app/models,app/schemas,app/services/
│   ├── app/ws,app/security,app/simulation/
│   ├── migrations/ (Alembic)    # 팀원 B 소유
│   ├── tests/
│   └── requirements.lock 또는 uv.lock
├── contracts/
│   ├── openapi.yaml              # API 단일 기준
│   ├── domain.schema.json        # 공통 도메인 스키마
│   └── ws.protocol.md            # 메시지 및 잠금 프로토콜
├── fixtures/                     # 공용 샘플 도면/작품/씬
├── infra/nginx,infra/systemd,infra/scripts/
└── docs/ADR/,docs/test-results/,docs/AWS_RUNBOOK.md
```

- A는 `frontend`의 페이지/2D/3D/WS client와 2D 좌표/렌더 계산 테스트를 담당. B는 FastAPI/DB/WS server/S3/EC2/OpenCV/worker를 담당. 서로의 모듈 수정을 피한다.
- **공유 작업:** OpenAPI·Schema 변경은 양쪽 승인(간단한 PR 코멘트로 충분), 모델 형식은 계약 생성 결과만 가져간다.
- `main`은 시연 가능한 통합본, `feature/a-*`,`feature/b-*` 분기. PR은 `FR/AT`, 수정 파일, 스키마 변경 여부, 실행 증거 포함. 서로 다른 AI가 같은 브랜치/파일을 동시에 편집하지 않는다.
- 기능별 코드가 아직 없다면 팀원 A는 `fixtures/scene.json`과 Mock Service Worker/정적 fixture로, 팀원 B는 API 계약 테스트로 독립 작업한다.

## 5. 좌표계·공간 및 작품 배치 계약 (**필수 불변식**)

### 5.1 전역 좌표

- 모든 서버 좌표 `meter` 단위. 3D: `x`는 평면도 오른쪽, `z`는 평면도 아래쪽, `y`는 위쪽. 원점 `(0,0,0)`은 전시장 **좌상단 바닥 모서리**. 가로 `W`, 깊이 `D`; `0≤x≤W`, `0≤z≤D`, `y≥0`.
- 2D Canvas 화면 좌표 `(px,py)`는 zoom/pan을 역변환한 뒤 `xM=(px-originPxX)/pixelsPerMeter`,`zM=(py-originPxY)/pixelsPerMeter`. 단순 기존 `%` 자료는 `xM=W*xPct/100`, `zM=D*yPct/100`으로 **최초 1회 가져오기**. 퍼센트 값을 API로 내보내지 않는다.
- 폭/깊이 최소·최대 [D]: `W,D ∈ [4,50]` m, 벽 높이 기본 3 m, 두께 기본 0.12 m, 그리드 시뮬레이션 0.5 m(성능 제약 시 1 m). 벽은 수평 또는 수직, 길이 최소 0.5 m. 값이 경계를 벗어나면 422.
- `Exhibition.version`은 제목/공개/최종 시안 변경 때 증가; `geometryVersion`은 공간(벽·문) 편집 때마다 증가. `layoutVersion`은 해당 시안의 작품 배치 변경 때 증가. `placement.version`은 단일 작품 배치 변경 때 증가. 클라이언트는 각각 `expectedVersion`을 제공.

### 5.2 전시장 구조

- `Exhibition`이 W/D와 visibility, owner, finalLayoutId를 보유. `Wall`은 `id`, `p1{xM,zM}`, `p2{xM,zM}`, `heightM`, `thicknessM`, `isBoundary`, `frontSign(+1|-1)`. 외곽 벽 4개는 최초 생성·ID 영속, 공간 크기로 위치 정의(외곽 벽 끝점 직접 편집 금지, 전시장 W/D 변경으로만 변경); 내부 벽은 직접 편집.
- `Door`는 `id`, `wallId`, `offsetM`, `widthM`, `heightM`, `role:'entrance'|'exit'|'both'`. **최소 1개 entrance와 1개 exit**(같은 `both`도 가능). 오프셋은 벽 시작점에서 접선 방향 거리. 문 폭은 벽 안에 완전히 들어가야 하며 문과 벽면 작품 구간 겹침 불허.
- **벽 보호:** `PUT /geometry` 변경 요청 시 수정/삭제/길이 조정/부착 면 변경 대상 벽이 `placements.wall_id`에 1건이라도 참조되면 `409 WALL_HAS_PLACEMENTS`(시안 수 및 작품 ID 반환). 먼저 각 시안에서 관련 `placement`만 삭제. `Artwork` 원본과 다른 벽의 배치는 보존. 벽을 건드리지 않는 새 내부 벽 추가는 가능. **문을 새로 뚫거나 이동·폭 변경하는 것 역시 그 벽의 구조 변경이므로 해당 벽에 배치가 남아 있으면 409**. 기존 문이 겹치지 않는다고 무조건 허용하지 않는다. 삭제 전에 다른 배치에 영향이 없는지 모두 검증. 잠금 중이거나 공개 전시는 geometry 편집 금지.
- **동일 공간:** 여러 `layouts`는 한 `exhibition.geometryVersion`을 공유. 벽/문은 시안별 복제하지 않음. 시뮬레이션 실행 시 당시 `geometrySnapshot` 및 `layoutSnapshot`을 복사 저장하여 나중 편집과 무관하게 재현.

### 5.3 벽면 이미지와 바닥 GLB의 구분

`Artwork.kind`는 `painting|photo|sculpture`; 원본 이미지 JPG/PNG 또는 GLB 파일은 `Asset` 참조. `Placement.mode`는 `wall|floor`로 구분한다.

**벽면 작품(`wall`) 저장:** `{artworkId,layoutId,mode:'wall',wallId,offsetM,centerYM,side:1|-1,widthM,heightM,depthM,rotationDeg,version}`. `offsetM`은 벽 시작점에서 중심까지 접선 거리, `centerYM`은 바닥에서 액자 중심 높이(기본 1.55m), `rotationDeg`는 **벽면 법선을 축으로 한 평면 내 회전**(기본 0, MVP는 ±15도 제한). 2D에서 높이 변화를 표시하기 어려우므로 우측 속성 패널에서 조절.

**조각(`floor`) 저장:** `{artworkId,layoutId,mode:'floor',xM,zM,widthM,heightM,depthM,rotationDeg,version}`. 바닥 접지 `minY=0`을 유지하고 `rotationDeg`는 세계 `+y`축 회전(요). 높이 편집은 물체의 `heightM` 크기를 변경하며 공중 부유는 P2로 제외.

**벽 3D 변환 수식:**

```text
A=(x1,0,z1), B=(x2,0,z2), L=|B-A|
t=(B-A)/L                   # 벽 접선(xz평면)
up=(0,1,0)
n=normalize(cross(t,up))     # 기본 법선
n = side*n                   # 작품이 향하는 쪽
R의 열 벡터 = (side*t, up, n) # 이미지 로컬 +X/+Y/+Z → 3D 방향, 우수 좌표계
P = A + offsetM*t + centerYM*up + (thicknessM/2+0.012)*n
```

- 이미지는 texture가 입혀진 얇은 Plane/Box(실제 폭·높이)로 렌더링; 작품이 벽의 끝/문/다른 작품과 겹치거나 벽 밖으로 나가면 422. 회전된 bounding rectangle로 충돌 검증(최소는 회전된 사각형의 bounding box 검사로 보수적 차단). URL은 인증/공개 정책에 따른 임시 S3 GET URL; 만료 시 다시 발급.
- GLB는 원본 bounding box를 구해 `widthM,heightM,depthM` 목표 크기로 정규화하고 `minY=0`으로 접지. 외부 URL 로드/스크립트 참조가 필요 없는 self-contained GLB만 허용. 바닥 경계·벽 충돌·다른 작품 충돌 확인.
- 3D 배치 방식: **(a)** 이미지 작품 선택 → 3D에서 벽을 클릭(raycaster) → hit point를 벽 접선에 투영해 `offsetM`, `centerYM` 계산 → 프리뷰 → 저장. **(b)** 조각 선택 → 바닥 클릭 → `(xM,zM)` 설정. 기존 작품을 클릭하면 R3F TransformControls(translate/rotate/scale) 또는 inspector로 변경. 드래그 중 카메라 이동 비활성, 확정 시 하나의 공통 REST API 이용.
- 2D는 그림 작품의 벽 위치를 얇은 마커/액자 폭으로 표시하고, 조각은 사각 footprint로 표시. 어느 편집기에서 저장하든 동일한 `Placement`를 재조회·렌더한다.

### 5.4 3D 카메라·관람 충돌

- 편집자 `OrbitControls` 중심 자유 회전/줌/이동(벽 선택·작품 선택 지원), 관람객은 **PointerLock 기반 WASD 1인칭**, 카메라 눈높이 기본 1.65m, 이동 기본 1.2m/s; Shift 달리기/점프/자세 변화는 P2.
- 플레이어의 반지름 0.25m, 벽/조각 충돌 캡슐/원형 발자국. 첫 구현은 2D XZ 슬라이딩 충돌 검사(축별 이동 허용), 벽/조각 footprint를 충돌체로 사용. 문은 충돌체에서 간격을 뺀다. ESC는 PointerLock 해제, '퇴장'은 별도 클릭 UI 제공. 시점/카메라 위치를 `Artwork` 좌표에 저장하지 않음.

## 6. 기능별 실제 구현 절차 (화면 → 상태 → API → 저장 → 검증)

| ID | 화면/동작 | 프론트 담당 구현 | 백엔드·저장 | 완료 판정 |
|---|---|---|---|---|
| M01 | 회원가입/로그인/로그아웃 | AccountDialog, useAuth, 로그인 보호 화면 | Argon2id 해시+서버 세션 쿠키, `register/login/me/logout/csrf` | 다른 이메일을 입력해도 타인 권한으로 로그인 불가, 로그아웃 후 401 |
| M02 | 새 전시 생성 | 기존 create 모달/실측값 입력 | Exhibition + 기본 A시안 + 외곽 벽/기본 `both` 문 원자 생성 | 새로고침 후 유지, owner 부여 |
| M03 | 평면도 업로드·벽 후보 | 이미지 미리보기, 후보 승인/수정 UI | S3 파일, OpenCV 후보 검출(수평·수직), `analyze`는 DB 미수정 | 합성 도면에서 선 검출, 실패 시 빈 전시장/수동 편집 |
| M04 | 2D 공간 편집 | Konva Stage, WallTool, DoorTool, snap/inspector | `PUT /geometry`+version, 벽 참조·문 유효성 서버 검증 | 붙은 작품 남아 있는 벽 삭제/이동 409 |
| M05 | 작품 등록 | AddArtworkModal, 이미지/GLB 업로드, 파일 상태 | S3 presigned PUT→complete→Artwork catalog | 파일 유형/크기 검증, 재접속 후 로드 |
| M06 | 시안 A/B 생성/복제/삭제 | LayoutTabs, disabled 상태 | layouts/placements 별도 레코드 | A 편집해도 B 배치 불변, 마지막 시안 삭제 불가 |
| M07 | 2D 작품 편집 | ArtworkLayer/Inspector, drag/rotate/size | Lock acquire→preview→PUT placement→commit | cm 단위 오차 없이 재조회 좌표 일치(저장 m) |
| M08 | 3D 작품 편집 | R3F Editor, WallsMesh, ArtworkMesh, SculptureModel, controls | M07과 **같은** `PUT placement` | 3D에서 추가·위치·회전·크기·높이 수정 후 2D 즉시 반영 |
| M09 | 2인 협업 | WS client, 재연결/잠금 표시/동기화 | 단일 FastAPI WS hub + edit_locks table | 두 기기 동시 수정 1명만 저장, 재접속 후 DB와 일치 |
| M10 | 전시 초대 | 초대 링크 복사·수락 화면 | 256비트 bearer invite token의 SHA-256 hash, 만료·1회 사용 | 로그인한 회원이 링크 수락 후 edit/view 획득 |
| M11 | A/B 시뮬레이션 | 조건 입력, progress polling, 결과 탭·heatmap | job enqueue→EC2 Python worker→S3 결과 | 같은 시드·버전에서 100명×2안×10회 결과 재현 |
| M12 | 비회원 관람 | PublicCard→정보→동의→관람 | 동의 session 발급, `visit` 토큰만으로 public scene 접근 | 거절 시 미입장, 개인정보 없는 세션만 기록 |
| M13 | 관람 로그/비교 | 1초 단위 이동 batch, 작품 view 이벤트, 비교 UI | 좌표/시간/방문 기록; 실제 온라인 관람과 시뮬레이션 비교 | 표본 수/정의/한계 표시; 모델 수치와 로그 혼합 금지 |
| M14 | 설치안 출력 | 시안 선택, CSV/JSON 버튼 | 서버에서 좌표·버전·일자 기록한 파일 생성 | 다운로드 대상은 선택 시안, finalLayout 변경 없음 |
| M15 | AWS 배포/운영 | 프론트 빌드 | Nginx/EC2/S3/IAM/CloudWatch 검증 | 외부 두 기기 HTTPS·WSS, 기동/중단/복구 재현 |

### 6.1 UI 화면 연결의 필수 기준

현재 데모 흐름을 유지한다: `홈(공개/내 참여)` → `새 전시/관리` → `2D 편집` ↔ `편집자 3D` → `시뮬레이션` → `비교` → `설치안 출력`. 공개 관람객은 `홈 공개 카드` → `전시 소개` → **동의 모달(동의 전 기록 없음)** → `전체화면 관람` → `퇴장`. 각 단계의 아직 구현되지 않은 기능은 *명시적 미지원*으로 처리.

**3D 추가 UI 세부:** 3D 뷰 좌측 작품 카탈로그(이미지/GLB) → `배치하기` → 벽/바닥 hover를 초록 유효/빨강 무효로 표시 → 클릭 시 draft 객체 생성 → 속성 패널에서 조절 → `저장` 확정 또는 `취소`. 편집 잠금 실패·벽 충돌·다른 시안 공개 잠금은 사용자에게 원인 표시. 카메라와 TransformControls의 pointer capture는 동시에 동작하지 않도록 제어.

## 7. 인증·권한·초대·개인정보 계약

- 전시 owner는 1명, member `edit/view`. `owner/edit`만 비공개 시안·작품 편집, `owner`만 공개/최종안/권한 변경, `view`는 비공개 조회. **전시 생성은 모든 로그인 계정**. 방문객은 공개 전시 소개만 비로그인 열람, **동의 후 발급된 방문 토큰**으로만 실제 3D scene 조회.
- 회원가입: 이메일(형식 검증, 소문자·trim), 비밀번호 최소 10자·최대 128자, 표시 이름 1~60자, 서버 `argon2id` 해시. **실제 이메일 검증 기능은 이번 범위에 없음** → 이메일 주소 소유 증명이라고 표기 금지. 비밀번호를 DB/로그에 평문 저장 금지.
- 로그인: 세션 토큰 256비트 랜덤, DB에는 SHA-256 hash, 쿠키 `maru_session; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=86400`(로컬 http://localhost dev에만 Secure 비활성). 상태 변경은 `Origin` 검사 + CSRF 토큰(`X-CSRF-Token`) 검증. 탈퇴/비밀번호 재설정은 P2, 데모 계정은 수동으로 여러 개 등록.
- 초대: owner가 role, 만료 7일, 1회 수락 링크 `/invite/<token>` 생성. 서버에는 토큰 해시만 저장하고 평문은 발급 응답 1회 표시. 현재 이메일 인증이 없으므로 **토큰 소지 자체를 초대 권한**으로 취급하며, 이메일 문자열과 일치한다고 자동 신뢰하지 않음. 수락자는 로그인 필수; 중복 수락·이미 멤버는 적절히 409. `invite_token`을 일반 로그에 남기지 않음. 퇴출된 멤버의 기존 WS 세션도 즉시 닫음.
- 게스트 관람: 동의 모달은 목적(온라인 동선 참고용), 기록 항목(x,z,시간,작품), 보존기간(기본 **7일** [D]), 삭제 방법(퇴장 후 토큰 기반 삭제) 안내. 미동의 시 scene 제공하지 않음. 동의 POST 성공 시 `visitToken` 수령(메모리/sessionStorage에 임시 보관; localStorage 영구 저장 금지), `Authorization: Bearer`로 guest API 호출. IP/이메일 등 개인식별정보를 기록 분석 데이터에 붙이지 않음. 방문 후 7일 지나면 purge job 수동/시작 시 정리. 철회 시 토큰으로 방문 로그 삭제하고 관람 종료. 비회원 로그는 오프라인 관람객 행동으로 간주하지 않음.
- 공개 잠금: `visibility=public`인 동안 geometry/placement/artwork/시안/final 편집을 409로 거절. 공개는 확정된 시안이 있어야 가능. 공개 페이지가 파일을 보여줄 때도 private S3를 public-read로 바꾸지 않는다.

## 8. REST API 계약과 오류 의미

OpenAPI의 경로를 변경하지 않고 구현한다. **프론트엔드 요청은 `fetch('/api/...',{credentials:'include'})`; `Authorization`은 방문 토큰과 같이 인증 방식이 다른 경우만 사용.** JSON 키는 camelCase, DB 컬럼은 snake_case; 변환은 Pydantic serializer에서 수행.

| 영역 | API 군 | 핵심 계약 |
|---|---|---|
| 인증 | `/auth/register|login|logout|me|csrf` | 서버 세션, 401/403, CSRF |
| 전시·권한 | `/exhibitions`, `/{id}`, `/visibility`, `/final-layout`, `/invitations`, `/invitations/accept`, `/members` | owner/edit/view, 버전 및 409 |
| 공간 | `/exhibitions/{id}/geometry` GET/PUT, `/floorplans/analyze` POST | 원자적 편집, attachment 전역 검사 |
| 파일 | `/assets/uploads` POST, `/assets/{id}/complete` POST, `/assets/{id}/read-url` GET | S3 객체 검증 완료 후 사용 가능 |
| 작품 | `/exhibitions/{id}/artworks` GET/POST | 원본 Artwork와 시안 Placement 분리 |
| 시안 | `/exhibitions/{id}/layouts`, `/layouts/{id}/duplicate`, `/layouts/{id}`, `/layouts/{id}/placements`, `/layouts/{id}/scene` | 시안 버전, 빈 시안/복제 의미 구분 |
| 배치 | `/layouts/{id}/placements/{artworkId}` PUT/DELETE | 잠금 토큰 + expectedVersion, 같은 엔드포인트 2D/3D |
| 실험 | `/simulations/compare`, `/simulations/{id}`, `/results` | worker 비동기, 진행 조회는 REST polling |
| 관람 | `/public/exhibitions/{id}`, `/visits/start`, `/visits/{id}/scene|events|finish|revoke` | 동의 토큰 검증 |
| 결과 | `/exhibitions/{id}/observations/compare`, `/layouts/{id}/export.csv|summary.json` | 표본 수·단위 표기 |

**오류 표준:** `400` 형식 파싱 오류, `401` 로그인/토큰 없음, `403` 권한 없음, `404` 대상 없음(타 전시 자원도 404 반환해 존재 노출 억제), `409` 공개 잠금/낙관적 버전 충돌/벽 참조/중복, `422` 좌표·충돌/스키마 오류, `423` 다른 사용자 편집 잠금, `429` 빈도 초과, `500` 내부 오류. 서버 응답 `{"error":{"code":"WALL_HAS_PLACEMENTS","message":"...","details":{"wallId":"...","affectedLayouts":["..."]}},"requestId":"..."}` 형태. 모든 응답에 `X-Request-Id` 포함.

**쓰기 요청 불변식:** 클라이언트 `expectedVersion` 필수, DB transaction 안에서 검사 후 갱신, 실패 시 값을 저장하지 않고 `409 VERSION_CONFLICT`+최신 버전 반환. **WS `artwork.preview`는 DB에 기록되지 않는다.** 편집자 2명이 드래그를 시작할 때 lock acquire 성공한 한 명만 최종 PUT 가능; 잠금 만료 시 새로운 토큰을 받아야 한다.

### 8.1 S3 업로드 3단계

1. 클라이언트는 파일 선택→크기/MIME 확인→`POST /assets/uploads`(`purpose:floorplan|artwork|poster`, `exhibitionId`, `filename`, `mimeType`, `sizeBytes`). 서버는 미완료 Asset과 새 랜덤 key를 생성, 5분짜리 **presigned PUT URL** 반환.
2. 브라우저는 서명된 Content-Type 등 일치하는 헤더로 S3에 직접 PUT한다. S3 CORS는 PUT/HEAD/GET과 필요한 헤더만 허용(임시 터널 도메인 변화로 `AllowedOrigins=*`를 쓰는 경우, credential 전송 금지·URL 만료로 제한; 테스트 후 좁힐 것).
3. `POST /assets/{id}/complete` 호출→서버 `HeadObject`로 크기, GET 일부로 파일 signature 검증(`PNG/JPEG`, `glTF` GLB), 최종 상태 `ready`. 실제 작품 DB 생성은 **ready Asset**만 참조. 실패 시 pending asset 정리. 이름은 전부 안전한 서버 UUID key로 저장, 원본 파일명은 표시용만 사용. CORS/서명 제약으로 실습이 막히면 ADR로 EC2 스트리밍 업로드 대체안을 허용하되 두 구현 혼용 금지.

**초기 파일 제한 [D]:** 도면 PNG/JPEG/WebP 8MB, 작품 PNG/JPEG 8MB, GLB 15MB, 포스터 PNG/JPEG 8MB. GLB 확장자·MIME·헤더·복합 버퍼 길이를 확인하고 외부 종속 URL을 거절. S3 파일은 private, presigned GET URL TTL 10분. 업로드/다운로드에 요금이 발생할 수 있으므로 수량/용량 로그를 남긴다.

## 9. DB ERD와 필수 제약

| 테이블 | 중요 컬럼·키 | 필수 무결성 |
|---|---|---|
| `users` | id UUID PK, email UNIQUE, password_hash, display_name, created_at | 소문자 정규화, hash 불변 |
| `sessions` | token_hash PK, user_id FK, csrf_hash, expires_at, revoked_at | 만료/폐기 세션 거절 |
| `exhibitions` | id, owner_id, title, description, width_m,depth_m,visibility,version,geometry_version,final_layout_id | owner 1명, finalLayout 같은 전시 소속 |
| `memberships` | exhibition_id,user_id,role | UNIQUE(exhibition_id,user_id), owner 중복 저장 금지 |
| `invitations` | id,exhibition_id,role,token_hash,expires_at,accepted_at | token_hash UNIQUE, 1회 수락 |
| `assets` | id,exhibition_id,purpose,s3_key,mime,size_bytes,status | s3_key UNIQUE, status pending/ready/failed |
| `floorplans` | id,exhibition_id,asset_id,recognized_json,created_at | 후보는 승인 전 geometry와 구분 |
| `walls` | id,exhibition_id,p1_x_m,p1_z_m,p2_x_m,p2_z_m,height_m,thickness_m,is_boundary,front_sign | x1=x2 XOR z1=z2, 같은 전시 |
| `doors` | id,exhibition_id,wall_id,offset_m,width_m,height_m,role | wall과 같은 전시, 위치 유효 |
| `artworks` | id,exhibition_id,asset_id,title,kind,created_at | asset ready, kind/file 호환 |
| `layouts` | id,exhibition_id,name,version,created_at,deleted_at | 최소 하나; UNIQUE(exhibition_id,name) active |
| `placements` | id,layout_id,artwork_id,mode,wall_id nullable,offset_m nullable,center_y_m nullable,side nullable,x_m nullable,z_m nullable,width_m,height_m,depth_m,rotation_deg,version | UNIQUE(layout_id,artwork_id), mode와 FK 규칙 검증 |
| `edit_locks` | layout_id,artwork_id,token_hash,holder_user_id,expires_at | UNIQUE(layout_id,artwork_id), TTL |
| `simulation_runs` | id,exhibition_id,input_snapshot_json,engine_version,params_json,status,progress,created_at,finished_at,error_code | 결과 재현·기존 시안 불변 스냅샷 |
| `simulation_results` | id,run_id,layout_id,metrics_json,path_s3_key,heatmap_s3_key | run의 시안에 귀속 |
| `visit_sessions` | id,exhibition_id,layout_id,token_hash,consent_version,consented_at,expires_at,ended_at | 유효 동의 세션만 기록 |
| `visit_events` | id,session_id,t_sec,x_m,z_m,type,artwork_id nullable | 유효 좌표·속도·빈도 제한 |
| `audit_logs` | id,exhibition_id,actor_id,action,before_json,after_json,at | 권한·공개·벽 변경 추적 |

`PRAGMA foreign_keys=ON`; `journal_mode=WAL`; `busy_timeout=5000`; SQLite 파일은 `/var/lib/maru/maru.db`(EBS 영속 볼륨)에 위치. DB session은 request별 열고 닫으며 transaction 경계 내부에서 버전 검사. 부하가 많은 실험 로그는 1초 batch 업로드하며 event 테이블에 인덱스 `(session_id,t_sec)`; WS presence는 DB 영속할 필요 없음. **S3 객체를 지웠을 때 DB가 참조하는 현상을 방지하기 위해 논리 삭제/정리 큐 사용**. Alembic migration 없이는 배포 DB 스키마 변경 금지.

## 10. WebSocket 동시 편집 프로토콜

`wss://<current-origin>/ws/exhibitions/{exhibitionId}`. 세션 쿠키·권한·Origin 확인. 한 EC2+단일 Uvicorn 프로세스만 모든 편집 채널을 소유(멀티 프로세스는 Redis 등의 메시지 버스 없이는 금지). WS는 실시간 임시 상태 전달, **REST DB commit이 유일한 저장**.

- 클라 접속 후 서버 `system.hello`(serverTime, geometryVersion), `presence.snapshot`; 시안마다 `layout.subscribe({layoutId})`.
- `lock.acquire({layoutId,artworkId})` → 서버 `lock.granted({lockToken,expiresAt})` 또는 `lock.denied({holder,expiresAt})`. TTL 20초, 보유자는 8초마다 `lock.renew`; 서버는 권한/공개 상태를 재검증한다.
- 편집 드래그 중 `placement.preview` 최대 10Hz; 해당 layout 구독자에게만 브로드캐스트(미저장). 저장 시 REST `PUT`에 `X-Edit-Lock` token과 `expectedVersion` 포함. 서버 transaction 후 `placement.committed`(최신 placement/version)를 브로드캐스트, 클라이언트는 Query cache를 최신으로 덮거나 무효화한다.
- `lock.release`, 연결 종료 시 잠금 만료(가능하면 즉시 반환) 처리. 잠금 획득을 위해 존재하지 않는 Placement의 `(layoutId,artworkId)`도 선점 가능(신규 배치).
- 이동 중 네트워크가 끊기면 draft를 폐기/선택적으로 재적용 UI 표시, 재연결 후 **GET scene + GET placements로 전량 동기화**. WS 이벤트 유실을 가정하며 로컬 이벤트 재생만으로 상태 복원 금지.
- 모든 이벤트는 `{type,eventId,exhibitionId,layoutId?,payload,sentAt}` 봉투. 상세 예시·규칙은 `contracts/ws.protocol.md`.

## 11. 도면 인식과 시뮬레이션 실행 세부

### 11.1 도면 인식(OpenCV on EC2)

1. 이미지를 S3에 업로드해 `ready` 확인; 요청에는 실제 `widthM,depthM`, 원본 방향과 bbox(전시장 외곽 사각형 픽셀 좌표)를 입력한다. **스케일이 없는 이미지로 물리 크기를 추정하지 않는다.**
2. OpenCV grayscale → adaptive threshold → morphology open/close → horizontal/vertical HoughLinesP → 짧은 선 제거 → 동일 직선 가까운 구간 병합 → bbox 기준 정규화 좌표 [0,1] → meter로 변환.
3. `wallCandidates:[{p1,p2,confidence,source:'detected'}]` 반환. confidence는 **경험적 힌트**, 확률적 정확도 보장 아님. 원본 도면에 이미 그려진 문/문자/치수선은 오류 가능하므로 사람이 승인·수정하도록 함.
4. 미리보기에서 벽 후보를 `추가/삭제/이동`, 문 생성, 기존 외곽 벽과 중복 제거 → `PUT geometry`로 승인된 결과만 저장. 검출 실패 시 **빈 직사각형 공간 + 수동 벽**으로 진행 가능.
5. fixture: `fixtures/floorplan_orthogonal.png`에서 내부 수평·수직 벽 후보가 하나 이상 나오고, 경계 밖 좌표가 없는지 시험. 도면 해상도/비율 다를 때 중심 투영 테스트.

### 11.2 시뮬레이션 엔진 (독립 process)

- 입력: 공통 geometrySnapshot, 비교 2 layoutSnapshot, `visitorCount=100`, `repetitions=10`, `minStaySec=30`, `maxStaySec=70`, `arrivalsPerHour=60`, `seed=42`, `cellSizeM=0.5`. 값은 사용자 설정/데모 기본값이며 현실 관람 분포를 뜻하지 않는다.
- 프로필은 반복 `r`마다 `np.random.default_rng(seed + r)`로 **한 번 생성**하고 A/B에 동일한 속도(0.8~1.6m/s), 작품 선호도, 방문 비율(50~100%), 관람 기본시간, 입장시각을 복제해서 넣는다. 시안별 경로/선호 선택에 필요한 난수는 시안 순서에 흔들리지 않도록 **agentId + repeatId 기반 고정 난수 서브스트림**으로 생성한다.
- 방문 상태: `WAITING → CHOOSE_TARGET → WALKING → VIEWING → CHOOSE_TARGET ... → EXITING → FINISHED`.
- 격자: 공간 바깥/벽(문 열림 제외)/조각 footprint는 blocked; 회화 접근 위치는 벽에서 0.7~1.2m 안쪽의 탐색 가능 cell. 유효하지 않은 목표(벽 막힘/문 없는 폐쇄실)는 `unreachable`로 스킵하고 무한 루프 방지.
- A*: 4방향 이웃(대각선 코너 통과 방지), heuristic Manhattan, 이동 코스트 = grid step + `α×cellOccupancy` 혼잡 페널티; `α=2.0` [D] 고정. 점유 셀에 1명 초과 시 다음 tick 대기 또는 인접 무료 셀 우회, tick=0.5s. 감상 시간/도착 시점에 따라 동일 시안에서 실행 시간 달라짐. **시뮬레이션 모델일 뿐 실제 군중 안전 인증이 아님.**
- 목표 선택 점수 [D] `0.5*normalizedDistance - 0.35*interest + 0.15*normalizedCrowding`, 작은 값 우선; 선택 후보가 없으면 EXIT. 같은 동률에서는 artworkId 정렬, 모든 stochastic tie-break는 서브스트림 RNG로 정한다.
- 각 반복의 출력: 평균 이동거리 m, 평균 이동시간 s, 혼잡 대기시간 s, 작품별 방문율, 작품별 평균 감상시간 s, 구역별 누적 점유 히트맵, 샘플 대표 경로. 전체 평균과 표준편차를 A/B 동일 정의로 계산. 서로 다른 격자 크기/작품 카탈로그/벽 구조는 비교 요청 거절. 반복 실행이 많아 느리면 `queued/running/completed/failed` 표시, 프론트 2초 polling.
- DB 요청 시 `input_snapshot_json`에 벽/문/작품/시안 버전·엔진 버전·시드·설정 저장. worker는 SQLite `queued` job을 원자적으로 `running`으로 점유; **하나의 worker, 동시 job 1개**. 2초마다 progress commit, 결과 경로/히트맵 JSON을 S3 저장하고 DB 완료. 서버 재시작 시 오래된 `running`은 `failed:WORKER_INTERRUPTED`로 정리, 사용자가 재실행할 수 있게 함.
- **검증:** 동일 snapshot+seed→결과 JSON 동일(시간스탬프 제외); A/B 요청 배열 순서를 바꿔도 결과 동일; 장애물 통과 경로 없음; 100×2×10 실측 처리 시간과 EC2 사양을 발표 자료에 기록(처리 속도 보장값은 측정 전 선언 금지).

### 11.3 온라인 관측 데이터

- 동의 방문자 본인 좌표를 1초 간격 batch 전송, 작품 상세 열기/닫기와 `view_start`/`view_end` 이벤트 명시; 고정 위치에서 눈길이 향했다는 것만으로 작품 '관람'으로 판단 금지.
- 관측: `sessionCount`, 작품 방문 수/순위, 평균 작품 상세 열람 시간, 공간 이동 히트맵. 시뮬레이션과 단위·grid 변환을 맞추고 **온라인 환경과 에이전트 모델의 차이**를 눈에 띄게 표기. 표본 1~9명일 때 비교 수치는 **탐색용**으로 표기, 통계적 일반화 금지.

## 12. AWS 배포·보안·비용·정지 시 운영

**권한 현실 점검:** AWS Academy Learner Lab은 제한된 AWS 서비스/임시 자격증명을 제공한다. 교수 강의자료의 본 수업 실습 조건은 **$50 예산·랩 세션 4시간 종료**, 생성 리소스는 다음 세션에서 다시 기동 가능(세부 서비스별 예외는 실제 콘솔 확인). 인터넷의 구형 Learner Lab 가이드에 적힌 다른 크레딧 금액을 본 수업 예산으로 적용하지 않는다.

| AWS 서비스 | MARU의 실사용 | 권한·비용 체크 |
|---|---|---|
| EC2/EBS | 정적 SPA+API+실험 worker와 SQLite 영속 스토리지 | t3.small 등 가용 종류/가격/디스크 예산·잔여 크레딧 확인. **인스턴스 중지해도 EBS 등 비용 발생 가능** |
| S3 | private 도면·회화/GLB·결과·DB 백업 | bucket 생성/PUT/GET/HEAD/Presign 권한 실측, 파일 삭제/보관 정책 |
| IAM/LabRole | EC2→S3 등 AWS API 권한 | 기존 사전 제공 Role 재사용 가능 여부 확인; 임의 정책 생성/PassRole 불가 가능성 |
| CloudWatch | EC2 기본 CPU 지표, 가능 시 app 로그 전송 | 에이전트는 `logs:CreateLogStream/PutLogEvents`, `cloudwatch:PutMetricData` 허용 확인. 불가하면 `journalctl` 수집·스크린샷; **CloudWatch 사용 성공을 허위로 주장하지 않음** |
| Security Groups | 서버 포트 경계 | 공개 80/443은 HTTPS 경로 설정 시에만, SSH 22는 관리자 현재 IP만, 8000/SQLite 직접 공개 금지 |
| 추가 AWS | Lambda 등은 선택 | Learner Lab 실제 사용 가능·기능상의 이점·크레딧에 문제가 없을 때만 ADR |

### 12.1 도메인 없이 HTTPS/WSS

- 권장 **시연용 임시 HTTPS**: EC2 내 Nginx `127.0.0.1:8080` 또는 `localhost:80`을 실행하고, 허용된다면 EC2의 `cloudflared tunnel --url http://localhost:8080`으로 임시 `https://*.trycloudflare.com` 제공. 외부 80/443 개방 없이도 outbound tunnel로 접근 가능. **AWS 외부 서비스 의존임을 발표에서 투명하게 설명**한다.
- Quick Tunnel 주소는 매번 변경되며 개발·시연용, 가용성 보장 없음. Cloudflare로의 outbound 네트워크가 막히거나 학교 정책상 외부 터널이 금지되면 사용 중단 후 무료 도메인·TLS 가능한 대안을 검토한다. **HTTP 공개 주소로 인증 쿠키·비밀번호를 전송하지 않는다.**
- 프론트는 항상 상대경로 `/api`, `/ws` 사용. 로그인/WS 동작은 **실제 HTTPS 외부 기기 2대에서** 확인할 때만 출시 기준 통과. 초대 링크는 서버에 origin 저장하지 않고 접속 중인 `window.location.origin`과 토큰 경로를 합쳐 복사하므로 새 URL에서도 새로운 링크 생성 가능.

### 12.2 EC2 설치·기동 기준

- Ubuntu 24.04 LTS **또는 Learner Lab에서 허용하는 동급 Linux AMI**. 별도 root 로그인 금지. Python 3.12 venv, Node 22.x 빌드(빌드는 로컬/CI 후 dist 업로드 가능), Nginx, systemd.
- `maru-api.service`: `uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1`; `maru-worker.service`: Python module `app.simulation.worker`. 세션 종료 후 시작 시 두 서비스가 재기동되는지 체크.
- **S3 credentials:** 인스턴스 프로필/`LabRole` 접근이 정상일 때만 `boto3` default credential chain. Role 부착 불가 시 임시 자격증명을 EC2에 영구 저장하지 말고 담당자가 콘솔 권한과 세션 만료에 대응하는 별도 수동 절차 문서화. `.env`, `*.pem`, AWS 키는 Git/화면 공유/로그에 노출 금지.
- DB: `/var/lib/maru/maru.db`, 코드와 분리; DB 파일만 S3에 복사하지 말고 SQLite `.backup` API 또는 `sqlite3 .backup`으로 일관 스냅샷 생성 후 S3 `backups/YYYYMMDD/`로 저장; 복구 테스트에서 서비스 중지→복구→권한/시안/좌표 재확인.
- 비용: 랩 시작 전/중/종료 후 크레딧 확인, 사용 후 인스턴스 Stop, 디스크·S3 보유 용량/잔여 과금성 리소스 수동 점검. 비용 경보가 계정에서 불가하면 수동 비용 체크리스트 필수.

`docs/AWS_RUNBOOK.md`에 첫 생성→재시작→중지→장애 복구 명령·검증 항목이 있다.

## 13. 2인 병렬 일정(총 15영업일 목표, 남은 일정에 비례 조정)

| 구간 | A: 프론트 | B: 서버/AWS | 통합 게이트 |
|---|---|---|---|
| Day 1~2 | 기존 UI 캡처/라우팅 분리, 타입 생성, fixture scene | FastAPI 골격, DB/Alembic, `/healthz`, OpenAPI 설치 | 같은 fixtures와 계약 스키마 검증, dev 실행 |
| Day 3~4 | 가입/전시/시안, 2D Konva 벽·작품 | auth/invite/geometry/layout/artwork REST, S3 | 로그인 2계정, A 시안 작품 저장·다시 불러오기 |
| Day 5~6 | R3F 벽+이미지+GLB 렌더, 3D 클릭 배치/inspector | `scene` DTO, validator, 비공개 S3 URL | 2D→3D→2D 좌표 일치, 벽 참조 보호 |
| Day 7~8 | WS 클라이언트/잠금 표시/3D controls | WS 허브/lock atomic/update broadcast | **2대 동시 2D/3D 편집 + 충돌/재연결** P0 게이트 |
| Day 9~10 | 기존 디자인 정리, 공개 전시 소개·동의 UI | EC2 배포, TLS 검증, 권한/로깅 | EC2 외부 기기 2대, 업로드·인증·WS |
| Day 11~12 | 도면 보정 UI/결과 그래프 틀 | OpenCV 분석, Python A* worker | floorplan fixture 결과 수동 보정, A/B 비교 API |
| Day 13~14 | 관람 1인칭/동의·로그/CSV | 관람 API·결과 저장·백업 | 100×2×10 실측, 관람 로그·비교/내보내기 |
| Day 15 | UI 오류/성능/발표 | 비용·복구·CloudWatch 가능한 범위 | 필수 AT 체크, 실패 기능은 명시하고 시연 |

**기간이 10일 정도로 더 짧다면:** Day 1~8의 P0를 먼저 완료하고, P1 단계에서 `도면 자동 인식 → 시뮬레이션 → 관람 로그`의 순서를 협의해 구현한다. P0가 동작하지 않는데 P1을 동시에 무리하게 시작하는 것은 금지. 권장 매일 15분: 서로의 코드 변경 계약/차단 이슈 보고, PR 통합 테스트.

## 14. 자동 테스트·수용 기준 (AT)

| ID | 필수 검증 시나리오 | 결과/증거 |
|---|---|---|
| AT-01 | 회원 A/B 생성, B가 A의 private scene 요청 | B는 403/404, 회원 A만 조회 |
| AT-02 | 초대 링크 1회 사용, 만료/재사용/타인 권한 변경 | 정상 수락 1회, 나머지 409/403 |
| AT-03 | 전시 생성(도면 없음) | default 4벽·door(both)·빈 A시안 |
| AT-04 | A 시안 복제 후 A 작품 이동 | B는 기존 좌표 유지 |
| AT-05 | 회화의 벽 offset,centerY,rotation,크기 수정 | 2D↔3D 좌표 완전 일치, 재로그인 후 유지 |
| AT-06 | GLB 조각의 3D 바닥 클릭 추가/회전/크기 수정 | 2D footprint 동일, 바닥 아래 관통 없음 |
| AT-07 | 아무 시안에라도 그림이 붙어 있는 벽의 이동/삭제 | 409 WALL_HAS_PLACEMENTS, 변경 사항 0건 |
| AT-08 | 관련 모든 시안 placement 제거 후 벽 수정 | 성공; Artwork catalog는 살아 있음 |
| AT-09 | 두 사용자가 같은 작품 edit lock 동시 acquire | 한 명 granted, 다른 1명 denied; DB 중복 쓰기 없음 |
| AT-10 | 네트워크 단절/WS 재연결 + 오래된 PUT | 서버 재조회 동기화, stale version 409 |
| AT-11 | 공개 전시 수정 시도/미확정 공개 | 409, 공개 scene은 finalLayout 전용 |
| AT-12 | S3 URL 업로드+complete+재열기, 악성 확장자/용량 | 정상 파일만 ready, 비정상 422 |
| AT-13 | floorplan fixture 후보 인식→수동 삭제/이동 | 승인된 벽만 DB에 남음 |
| AT-14 | 시뮬레이션 seed=42 두 번/시안 순서 변경 | 결과 동일, A/B 같은 프로필, 경로 충돌 없음 |
| AT-15 | 100명×2안×10반복 실측 | 완료시간/EC2 사양/지표/실패율 기록(목표시간 미확정) |
| AT-16 | 관람객 동의 거절 | 3D 입장/이동 기록 생성 없음 |
| AT-17 | 비회원 동의→관람→로그→철회 | 토큰 기반 기록/삭제, 로그인 불필요 |
| AT-18 | 전시 finalLayout과 별도로 B 시안 CSV 다운로드 | B 데이터 출력, finalLayout 불변 |
| AT-19 | 랩 중지→재가동→DB 백업 복구 | 전시/권한/벽/시안과 S3 재조회 일치 |
| AT-20 | 외부 서로 다른 두 기기 HTTPS/WSS 협업 | 인증·파일·잠금·위치 동기화 성공 |

각 AT는 **절차, 테스트 계정/fixture, 기대 HTTP 상태, 실제 캡처/로그, 날짜, 담당자**를 `docs/test-results/AT-XX.md`에 기록. 필요한 Python: `pytest`, OpenAPI schema 검사, SQLite 트랜잭션 병렬 테스트, simulation golden test. 프론트: Vitest 좌표 변환, Playwright 최소 AT-04~10. PR 게이트 `npm ci && npm run typecheck && npm run build`와 `pytest -q`; 실패 PR merge 금지.

## 15. AI 모델에게 독립 구현을 맡기는 실무 규칙

- 모든 작업 요청의 시작에 **(1) PR 기준 SHA/브랜치, (2) 담당 경로, (3) FR/AT, (4) `contracts` 버전, (5) 변경 금지 경로, (6) 실행 테스트**를 넣는다. AI는 프론트 임의 자료구조/백엔드 임의 endpoint 신설 금지.
- **원본 UI 디자인 보호:** `templates.ts`/`styles.css`의 주요 구성과 레이아웃을 먼저 캡처, 필요 최소 범위에서 React 컴포넌트로 전환. 디자인 전면 교체 금지.
- 공통 계약이 불충분하면 구현을 임의 추측하지 말고 `docs/ADR/ADR-XXXX.md`로 의사결정 제안. 담당자 2명이 문서와 계약 파일을 함께 수정한 후 코드 수정.
- 새 데이터 필드를 추가하면 **Schema→OpenAPI→fixture→backend validator→frontend generated type→tests** 순으로 변경하고 1개 PR로 통합한다.
- 모든 완료 보고는 **수정한 파일 경로, 기능 시연 방법, 실제 통과 테스트, 알려진 미완료 문제, AWS 비용 변화**를 포함해야 한다.

**작업 지시 예시:**

```text
[MARU v3 contract task] FR: M08, AT: AT-05/06
브랜치: feature/a-3d-placement / 담당: frontend/src/features/editor3d/**
계약: docs/MARU_MASTER_PLAN_v3.md §5, contracts/domain.schema.json,
      contracts/openapi.yaml, contracts/ws.protocol.md
해야 할 일: 3D 작품 추가·이동·회전·크기·높이. Placement PUT은
            기존 공통 API 사용. scene fixture와 mock API로 독립 개발.
변경 금지: backend/**, contracts/**, frontend/src/lib/api/generated/**
완료 증거: typecheck/build, AT-05/06 재현 영상/테스트 로그.
```

## 16. 변경 관리(ADR), 오픈 리스크와 완료 정의

- ADR 포맷: `번호/날짜/변경 제안/기존 기준/근거·대안/영향 파일·DB migration/계약 테스트/두 사람 승인`. 변경 전/후 계약 버전을 기록. 예: `ADR-0001 React Konva 호환 버전 고정`, `ADR-0002 Learner Lab S3/IAM 권한 불가 시 업로드 경로 대체`.
- **현재 기술 게이트(실습 후 확인할 사실이지 제품 질문 아님):** (G1) EC2에서 S3 Head/Get/Put/Presign 권한 확보, (G2) CloudWatch logs 권한, (G3) 임시 HTTPS tunnel outbound 허용, (G4) t3.small 등 인스턴스·스토리지 예산, (G5) macOS/Windows 실제 로컬 실행 버전. 각 결과를 `docs/AWS_RUNBOOK.md` 점검표에 기입. 실패해도 막연히 'AWS 사용 완료'로 기록하지 않는다.
- 성능/정확도 위험: 3D TransformControls와 raycast 상호작용, scene URL 만료, SQLite write contention, 복잡한 도면 오인식, 기기별 WebGL 성능, S3 비용/임시 AWS 자격증명 만료. 매 게이트마다 재현 가능한 최소 테스트로 확인.
- **최종 완료 정의:** P0 AT-01~12, 19~20 모두 통과; 핵심 시연: (1) 관리자 로그인·전시 생성 → (2) 작품 업로드 → (3) 2D 배치 → (4) 다른 사용자 초대·WS 편집 → (5) 3D 직접 재배치 → (6) 2D/3D 동기화 → (7) AWS 재시작 후 보존. P1 시뮬레이션·관람·분석은 실제 통과한 것만 별도 시연한다. *미구현 기능을 구현됐다고 표시하지 않는다.*

## 17. 기술 자료 URL(2026-11-11 기준 확인)

- AWS Academy Learner Lab 공식: https://aws.amazon.com/training/awsacademy/
- AWS S3 presigned URL: https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html
- Amazon CloudWatch Agent IAM prerequisites: https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/prerequisites.html
- Cloudflare Quick Tunnel(개발 전용): https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/
- React Konva 호환: https://github.com/konvajs/react-konva/blob/master/README.md
- React Three Fiber React 버전 호환: https://r3f.docs.pmnd.rs/getting-started/introduction

> **마지막 주의:** 이 문서는 개발 합의를 위한 설계 및 계약이며 완성된 코드, AWS 배포, 성능·보안 실측을 의미하지 않는다. 학기 프로젝트의 목적은 검증 가능한 **AWS 사용과 서비스 구현**이다.
