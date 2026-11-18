# MARU 통합 상세 개발계획서 — 구현·API·테스트·운영 실행 기준

> 버전 2.0 · 2026-11-11 · 기준: 최신 React TypeScript ZIP 및 본 문서와 동반 제공되는 SRS v2.0  
> **이 계획서는 구현 지침**이다. 원 기획서에서 확인된 요구(P), React 현재 상태(C), 신규 결정 제안(D)은 구분한다.

## 1. 목표·완료 조건과 변경 원칙

MARU는 협업형 전시 제작(2D→3D), 2~3개 시안 동선 시뮬레이션, 동의한 온라인 관람의 경로 기록 및 비교, 최종 시안 선택과 설치안 다운로드를 제공한다. **동시접속 1,000명이나 오프라인 군중 예측 정확도를 주장하지 않는다.**

**출시 완료 기준(DoD):** `FR-001~041` 중 P0 전부에 대해 수용 테스트 통과, API 문서/DB 스키마/로컬 실행/EC2 배포 재현, 2기기 동시 편집, 2~3안 동일 조건 시뮬레이션, 동의 세션 비교, 출력 파일 검증. P1은 별도 게이트로 둔다.

### 1.1 현재 코드 출발점·기술 부채
| 구분 | 실제 근거 / 상태 |
|---|---|
| **C: 코드에서 확인됨** | `src/App.tsx`는 `templates.ts`를 렌더링하고 `legacy-controller.ts`가 이벤트를 처리. `localStorage('maru-demo-v2')`에 데이터 저장. |
| **P: 기획서에서 확인됨** | FastAPI + SQLite/SQLAlchemy + Python/NumPy/A* + S3/EC2 + WebSocket 구현 목표. |
| **D: 상세 설계 제안** | 아래 API JSON, DB 제약, 시간·범위 검증, 로그 정책, 권한 API는 구현을 위한 제안 계약이며 현재 코드로 보증되지 않음. 팀 합의 후 고정 필요. |
| **G: 코드와 기획 차이** | 코드의 `ArtworkPlacement`는 `%` 기반 `x,y,w,h`인 반면 기획서 목표는 `x_m,z_m` 등 실측 좌표. 12×8m는 현 UI 데모 가정. |
| **T: TypeScript 전환 단계** | `App.tsx`에서 `dangerouslySetInnerHTML` 사용, `legacy-controller.ts`는 `// @ts-nocheck`로 컴파일 타입 검사 일부 제외. React 상태 훅 기반 완전한 전환 아님. |


**최우선 변경:** `templates.ts`의 HTML 문자열+`dangerouslySetInnerHTML`+`legacy-controller.ts` 직접 DOM 조작을 분리한다. `localStorage`의 공유 데이터는 백엔드 저장으로 이전하고, `@ts-nocheck`는 단계적으로 제거한다. 이 상태를 완전 React 구현으로 간주하지 않는다.

## 2. 권장 저장소·개발 환경

```text
MARU/
  frontend/                 # React + TypeScript + Vite
    src/{app,pages,components,features,services,types,styles}/
  backend/                  # FastAPI + SQLAlchemy + Alembic
    app/{main.py,api,models,schemas,services,ws,security}/
    tests/ migrations/
  simulation/               # Python+NumPy; agents/pathfinding/metrics/tests
  infra/                    # EC2 deploy/nginx/systemd/backup/scripts
  docs/                     # SRS/plan/openapi/ERD/ADR/test-cases
  .github/workflows/
  README.md .gitignore .env.example
```

개발환경 목표: Node/Vite 및 Python 지원 버전은 팀이 lockfile과 `pyproject.toml`로 고정한다. GitHub `main`은 최종 릴리스, `develop`은 통합, `feature/<기능>`에서 PR로 합친다. PR 필수: 관련 FR/AT ID, 변경 요약, 검증 로그, API 변경 호환성.

### 2.1 업무 분장 (역할 기반 예시)

| 작업축 | 산출물 | 병렬 가능 선행 조건 |
|---|---|---|

| 프론트/UI | 컴포넌트/Router/API client/2D·3D/차트 | OpenAPI v0.1 및 좌표 계약 |

| 백엔드 | auth/전시/권한/시안/협업/관람 API | ERD·인가 행렬 |

| 시뮬레이션 | 에이전트·A*·시드·지표·경로 출력 | 좌표계·시나리오 JSON |

| 인프라/QA | EC2/S3/백업/CI/통합 E2E | 환경변수·배포 포트/보안 |

## 3. 개발 순서와 의존성 (전략적 절단)

| 순서 | 통합 수직 기능 | 선행/검증 | 관련 FR |
|---|---|---|---|

| 0 | 형상 관리/계약 확정 | UI 이벤트·API·DB ERD 및 좌표 단위 합의 | 전체 |

| 1 | 인증 + 전시 생성/관리 | 권한 검증/비공개 DB 지속 | 001~014 |

| 2 | 작품 파일 + 2D 시안 CRUD | S3/DB 저장, 빈 시안/복제, 공개잠금 | 017~023 |

| 3 | 3D 전시 편집자 뷰 + 실시간 협업 | 좌표 일치, 2기기 잠금·채팅 | 024~027 |

| 4 | 시뮬레이션 실행 + 결과 비교 | 2~3안 동일 프로필/시드 반복 | 031~034 |

| 5 | 동의 관람 + 로그 | 실제 3D 관람, 익명 동선 기록 | 028~030 |

| 6 | 관측 비교 + 확정/요청 + 출력 | 검증된 측정·내보내기 | 015~016,035~039 |

| 7 | AWS/복구/E2E | 외부 2기기 실사용 검수 | 040~041 |

## 4. React 마이그레이션 작업 상세

| 화면/모듈 | 현재 레거시 | 전환 컴포넌트/Hook | 서버 연동 | 완료 조건 |
|---|---|---|---|

| 사이드바/홈 | sidebar, view-home | AppShell, HomePage, ExhibitionCard, useExhibitions | exhibitions list | 공개/내참여 카드 분리 |

| 계정 | topbar, accountLoginOverlay | AccountMenu, LoginDialog, useAuth | auth/me/login/logout | 세션 인증, 계정 전환 권한 불변 |

| 전시 관리 | view-myshows | ExhibitionManagePage, ManageDrawer, MemberPanel | exhibitions/members | 하단 시트 내부 스크롤·권한 반영 |

| 새 전시 | createShowOverlay | CreateExhibitionDialog, FloorPlanUploader | exhibitions/create, upload | 빈 도면 fallback |

| 2D 편집 | view-editor, addArtModal | LayoutEditor, ArtworkList, PlacementInspector, ChatPanel | layouts/placements/ws | 빈 시안·복제·좌표 수정 |

| 3D 편집자 | view-gallery | EditorGallery3D, LightingPreview | scene | 시안 적용, 전체화면 |

| 공개 관람 | visitorExhibitionOverlay, immersiveExhibition | PublicGalleryPreview, VisitorGallery3D | public exhibition/visits | 동의 후 이동 |

| 시뮬레이션·결과 | view-simulation | SimulationPage, CompareResultTabs, PathChart, Heatmap | simulations | 2~3안 및 반복/분산 |

| 사전 관람 | view-previsit | PrevisitAnalysisPage | observations/compare | 좌측 관찰/우측 예측 동선·히트맵 |

| 설치안 출력 | view-installation | InstallationExportPage | export.csv/summary.json | 임의 시안 선택/확정 안 바뀜 |

구현 규칙: 페이지별 `useState/useReducer` 또는 검증된 상태 라이브러리를 사용하고 데이터 fetch·cache를 통일한다. DTO는 OpenAPI에서 생성하거나 TS `types`와 Pydantic 계약 테스트로 일치시킨다. 비즈니스 로직을 `document.getElementById`로 조작하지 않는다. 기존 템플릿의 디자인 토큰/마루 로고/포스터 2:3/4열 데스크톱 UI는 보존한다.

## 5. API 작업 목록·스키마 계약

본 계획의 API 입·출력은 **동반 SRS §5의 API-01~API-33** 가 단일 기준이다. `docs/openapi.yaml`과 `backend/app/schemas`를 이 계약에 따라 구현한다. 아래는 개발 순서별 담당 API다.

| 단계 | 담당 REST 범위 | DB/서비스 | 테스트 기준 |
|---|---|---|---|

| 인증 | API-01~03 | users, sessions | 401, 쿠키 및 CSRF |

| 전시·권한 | API-04~16 | exhibitions, memberships, invitations, approval_requests | owner 단일, 권한 403, 공개 409 |

| 편집·파일 | API-17~23 | layouts, placements, artworks, S3 | 빈 시안/복제/잠금/검증 |

| 시뮬레이션 | API-25~27 | simulation_runs/results | 재현성, 상태/오류 |

| 관람·분석 | API-28~31 | visit_sessions/events | 동의, 익명, 타임라인 |

| 출력 | API-32~33 | export service | 선택한 시안, UTF-8 CSV |

### 5.1 기본 Pydantic 입력 검증 제안(D)

```python
class SimulationCompareRequest(BaseModel):
    exhibitionId: str
    layoutIds: list[str] # 서로 다른 2~3개, 모두 동일 전시
    visitorCount: int = Field(ge=1, le=1000)   # 임시 상한, 부하 측정 후 확정
    repetitions: int = Field(ge=1, le=100)     # 임시 상한
    minStaySec: float = Field(gt=0)
    maxStaySec: float = Field(gt=0)
    arrivalsPerHour: float = Field(gt=0)
    seed: int
    # validator: minStaySec <= maxStaySec
```

### 5.2 인가·에러 통일

`require_user`, `require_member(exhibitionId)`, `require_can_edit`, `require_owner`, `require_private` 의존성을 제공한다. 상태 코드 401/403/404/409/422를 명확히 반환한다. 프론트에서 버튼 비활성화하더라도 직접 REST 요청을 반드시 다시 차단한다.

## 6. DB 설계 (구현용 상세 ERD 텍스트)

| 테이블 | 주요 컬럼·제약 | 비고 |
|---|---|---|

| users | id PK, email UNIQUE, display_name, password_hash(nullable only if OAuth), created_at | 로그인 인증 |

| sessions | id PK, user_id FK, expires_at, revoked_at | 서버 인증 |

| exhibitions | id PK, owner_id FK, title, description, visibility CHECK(private/public), final_layout_id nullable, width_m, depth_m, poster_key, version | FK 순환 finalLayout는 서비스에서 소속 확인 |

| memberships | exhibition_id FK, user_id FK, permission CHECK(edit/view), UNIQUE(exhibition_id,user_id) | owner는 exhibitions.owner_id가 단일 기준 |

| invitations | id, exhibition_id, invited_email, permission, invite_token_hash, expires_at, status | 수락 후 memberships 생성 |

| floorplan_walls | id, exhibition_id, p1_x_m,p1_z_m,p2_x_m,p2_z_m, source, confidence | 도면 인식 후보 구분 |

| artworks | id, exhibition_id, title, kind, asset_key, original_filename, uploader_id, created_at | 이미지/GLB 원본 |

| layouts | id, exhibition_id, display_name, version, created_at, deleted_at | 이름 A안/B안; ID 불변 |

| placements | id, layout_id, artwork_id, x_m,z_m,y_m,width_m,height_m, rotation_deg, wall_id, version, UNIQUE(layout_id,artwork_id) | 실측 좌표 계약 |

| edit_locks | layout_id, artwork_id, holder_id, token_hash, expires_at, UNIQUE(layout_id,artwork_id) | TTL 잠금 |

| chat_messages | id, exhibition_id, sender_id, text, created_at | 채팅 영속화 |

| approval_requests | id, exhibition_id, layout_id, requester_id, reason, status, resolved_by, resolved_at, response_comment | 상태 전이 |

| simulation_runs | id, exhibition_id, params_json, common_seed, engine_version, status, progress, created_at | 작업 큐 |

| simulation_layout_results | id, run_id, layout_id, layout_version, metrics_json, heatmap_key, path_key | 실험 결과 불변 |

| visit_sessions | id, exhibition_id, layout_id, consent_version, consented_at, anonymous_token_hash, started_at, ended_at | 실명 미수집 |

| visit_events | id, session_id, t_sec, x_m,z_m, artwork_id nullable,event_type | 주기 제한 |

| audit_logs | id, exhibition_id, actor_id, action, target_id, before_json, after_json, timestamp | 공개·승인·이양 감사 |

**SQLite 설정(D):** 외래키 ON, WAL 사용 시 백업 시점 일관성 확보, Alembic 마이그레이션. `final_layout_id`의 동일 전시 소속은 트랜잭션 서비스에서 확인하고 가능한 경우 FK 검증을 보조한다. 파일은 S3에만, DB에는 객체 키만 저장한다.

## 7. 시뮬레이션 알고리즘 구현 명세

### 7.1 입력·상태·출력

- 입력: 전시 공간(미터), 장애물/입구/출구/작품 배치, 선택 시안 2~3개, 방문자 수, 반복 수, 최소·최대 감상 시간(초), 시간당 입장 인원(명/시간), 시드.
- 에이전트 프로필(P): 보행속도 0.8~1.6m/s, 관람 선호, 감상시간 30~70초 초기 예시, 혼잡회피 0~1, 방문률 50~100%. **초기값은 추정/사용자 설정일 뿐 실측 근거 아님.**
- 상태기계(P): WAITING_TO_ENTER → CHOOSE_TARGET → WALKING → VIEWING → ... → EXITING → FINISHED.
- 경로(P): 0.5~1m 격자에서 A*, 충돌/점유량에 따른 감속·재탐색, 도달 불가 목표 예외.
- 출력: 세션별 방문 작품/좌표 트레이스, 셀 점유 히트맵, 이동거리·이동시간·혼잡지연·관람률·작품 체류시간, 반복별 값 및 집계 평균/분산.

### 7.2 비교 실험 공정성

각 반복 `r`에서 동일 seed로 한 방문자 집단(성향·속도·도착시간)을 **먼저 생성**하여 모든 시안에 똑같이 투입한다. 시안 배치로 이동 경로가 달라지는 건 허용한다. 실험 조건·격자 크기·분포·엔진 버전·시안 버전도 저장한다. 같은 입력/시드가 재현되는지 golden test를 둔다.

### 7.3 계산 파이프라인

```text
API 요청 -> 작업 ID/큐 -> 공간 격자화 -> 공통 에이전트 프로필 생성
 -> for 시안 in 선택안: for 반복 in N:
      도착 스케줄 -> 목표 선택 -> A* 이동/점유 제약 -> 감상 -> 퇴장
      이동 기록/지표 저장
 -> 반복 평균/분산/신뢰구간(표시 여부 협의) -> S3 JSON/경로/히트맵
 -> 결과 API/WS progress -> React 비교 탭
```

### 7.4 관찰·시뮬레이션 비교의 제한

공통 공간 좌표·격자 크기·시간 구간을 유지하고, 실제 기록의 동선/히트맵을 왼쪽, 시뮬레이션 경로/히트맵을 오른쪽에 둔다. 하단 수치 비교에는 표본수·시나리오/모델 한계를 명시한다. 실제 기록에는 작품 방문 이벤트가 없는 경우 해당 지표를 **결측**으로 표시한다. 온라인 기록을 오프라인 결과의 검증 데이터로 오인하지 않는다.

## 8. AWS 배포·네트워크·보안·백업

**기획서 기준(P):** EC2 한 대, S3 private bucket, SQLite, 보안그룹, IAM/CloudWatch. Learner Lab 예산·세션 제한 확인. 서비스별 제공 범위는 실제 계정에서 검증.

```text
Internet HTTPS/WSS -> (Nginx, EC2 단일 인스턴스)
  / -> frontend/dist
  /api/ -> FastAPI localhost:8000
  /ws/ -> FastAPI WS (Upgrade 헤더)
FastAPI -> SQLite /var/lib/maru/maru.db
FastAPI -> IAM role -> S3 private assets/results
Systemd -> api service / worker service (필요 시 동일 EC2 프로세스)
```

### 8.1 배포 작업 체크리스트

- [ ] EC2 지역/인스턴스/계정 한도 확인, 예산 알람/종료 절차 문서화
- [ ] SG: 443 공개, 22는 관리자 IP 제한(가능하면 SSM), 8000 포트 외부 비공개
- [ ] 도메인·TLS 확보 여부 확인; HTTPS가 없으면 인증 쿠키 보안 기준 충족 불가 → 배포 방식을 수정
- [ ] Node build 산출물 정적 배포; Python venv/locked requirements 설치
- [ ] 환경변수 `DATABASE_URL`, `S3_BUCKET`, `AWS_REGION`, `SESSION_SECRET`, `CORS_ORIGINS`는 서버 비밀 저장, repo 제외
- [ ] IAM: 특정 S3 prefix 읽기·쓰기만; 장기 액세스 키 사용 회피
- [ ] SQLite 주기 백업 및 복구 연습, S3 결과·원본 참조 점검
- [ ] 로그 레벨·비밀정보 마스킹·CloudWatch/로컬 로테이션
- [ ] 2대 기기 E2E, 재시작/재접속 복구, 발표 직전 예산/접속 확인

## 9. CI/CD·품질 기준

```text
feature/* PR -> npm ci && npm run typecheck && npm run build
             -> python -m pytest backend/tests simulation/tests
             -> OpenAPI 계약 테스트 + API 권한 시나리오
             -> develop 통합 테스트 -> main 최종 배포
```

Python 테스트는 pytest 기반, 백엔드 DB는 임시 테스트 DB. 편집 API는 접근 매트릭스(owner/edit/view/익명 × 공개/비공개)를 자동으로 검사한다. `@ts-nocheck` 제거는 각 모듈의 React 전환 PR 검수 항목으로 관리한다.

## 10. 4주 작업 계획 (원 기획 일정 보존 + 현 시점 보정)

원 기획서 일정은 2026-11-02~11-29(4주)로 명시되어 있고 오늘은 2026-11-11이다. 이미 지난 주차를 미래 작업으로 약속하지 않는다. 아래는 **개발 시작 후 4개 실행 단계**이며, 실제 달력 일정은 팀 진척에 따라 다시 확정한다.

| 실행 단계 | 상세 할 일 | 필수 산출물 | 데모·검수 게이트 |
|---|---|---|---|

| 1: 공통기반·전시/2D | OpenAPI 확정, ERD/Alembic, React 라우팅, 로그인/전시/권한, 작품/S3, 시안 CRUD | API 계약 v1, DB migration, 2D 저장 | AT-01~05, 07 |

| 2: 3D·협업·관람 | 2D→3D 좌표, Three/R3F, WebSocket, 편집 잠금, 동의·세션·위치 수집 | 2기기 협업, 동의 관람 | AT-06, 12~13 |

| 3: 시뮬레이션·비교 | NumPy agent, A*, 반복·시드, 상태·지표·경로/히트맵, UI 2~3안 비교 | 엔진 테스트, 분석 결과 화면 | AT-14~15 |

| 4: 관측비교·승인·출력·배포 | 사전 관람 관측, owner 이양/승인, CSV/JSON, AWS·백업·E2E/발표 | 시연 URL, 테스트 기록, README | AT-08~11,16~18 |

### 10.1 지연 시 범위 조정

P0를 기능 없이 삭제하는 대신 **핵심 세로 흐름**을 먼저 살린다: 전시 생성→배치 2안→공정 시뮬레이션→동의 관람→관측 비교→CSV 출력. P1 우선 제거: 화려한 아바타/특수 조명, 작품별 토론, 도면 고급 인식, 자동 PDF, CloudFront. 원래 기획의 완전한 기능 명세와 실제 시연 범위가 다르면 발표 자료에 분리해 쓴다.

## 11. 테스트 시나리오·발표 검증

동반 SRS §7의 AT-01~18을 그대로 사용한다. E2E 순서: **계정 로그인→전시 생성→작품 등록→시안 추가/복제→2인 협업→3D 편집자 미리보기→2안 동일 시드 실험→결과 분석→공개/동선동의→온라인 관람 기록→사전 관람 비교→최고 관리자 확정→설치안 CSV·JSON**. 공개 이후 편집 거부 및 비owner 승인 불가를 시연한다.

### 11.1 공학적 검증

- 동일 시드 결과 재현성, 두 배 유입률의 밀집·대기 지표 변화, 도달 불가 목표의 유한 종료.
- 단위 검사: 거리 m, 체류 sec, 입장률 persons/hour.
- 위치 이벤트 유효성: 익명 동의 토큰, 서버 timestamp, 좌표 범위, 재전송 방지.
- CSV 헤더와 실제 DB 좌표 대조 및 한글 인코딩.
- 백업 복구 전후 전시·시안·멤버·로그 샘플 수치 일치.

## 12. 신규 결정을 남길 ADR 및 완료 체크리스트

`docs/decisions/`에 인증 방식, 관람 동의 필수 정책, 보관/철회, 좌표계, 3D 자산 규격, 작업 큐, 인프라 TLS, 시안 공개 잠금/소유권 이양을 결정문으로 남긴다. SRS §8 미확정 문제를 담당자·결정일까지 채워야 개발 착수 기준을 만족한다.

**릴리스 체크:** [ ] React `typecheck`/build [ ] backend+simulation pytest [ ] OpenAPI 문서 [ ] 권한·공개 잠금 E2E [ ] 실제 데이터 vs 데모 구분 [ ] AWS 비용 확인 [ ] 외부 두 기기 [ ] 백업 복구 [ ] 샘플 익명 데이터 삭제 [ ] 마루 로고/테마 유지.
