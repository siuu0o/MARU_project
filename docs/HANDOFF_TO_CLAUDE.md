# MARU 전체 개발 인수인계 — Claude용

작성일: 2026-11-26 KST, **최신 갱신 2026-12-19 KST(§0)**. 전달자 B(백엔드·AWS), A는 프론트엔드 담당.
범위: 초기 B 개발/계약 보완 → A+B Day 8 통합 → Day 9~10 배포 → Day 11 도면 분석 → Day 12 실제 EC2 worker 검증
→ Day 13 통합(P1·P2·리플레이·분석 화면·ADR-0009) → 다음 작업(ADR-0010 최종 시안 승인, ADR-0011 AI 보고서).
이 문서는 과거 기록과 현재 상태를 구분한다. 과거 문서의 ‘미구현/미배포’ 문장을 현재 상태로 오해하지 말 것.
**§0이 최신이다. §1~§11은 2026-11-26 시점 기록이며 §0과 다르면 §0을 따른다.**

## 0. 최신 상태와 다음 할 일 — 2026-12-19

> **개발 종료 시점의 공식 기록은 맨 아래 §13 "최종 개발 결과"(2026-12-20)**, 발표자료용 요약은 §12다. 이 절과 §1~§11은 과정 기록이다.

### 0.1 사용자·작업 방식
- 사용자는 **B(백엔드·AWS)**. 모든 답변은 **한국어**로 짧게. A(프론트) 제품 코드는 기록된 예외(ADR-0008과 그 추가 절)에서만 B가 수정.
- 다음 개발은 사용자가 **Claude Code에서 Fable 모델로 새 창**에서 진행한다. 이 절만 읽어도 이어갈 수 있게 썼다.
- 비밀번호·키·토큰을 채팅으로 요청하지 않는다. 운영 DB migration 전에는 사용자 확인 + 백업.
- develop/main 병합·force push·reset·rebase 금지. main 병합(GitHub Contributors 표시용)은 사용자와 A 합의 후에만.

### 0.2 코드·브랜치 위치
| 항목 | 값 |
| --- | --- |
| 작업 worktree | `/private/tmp/maru-day12-integration` (재부팅 시 사라짐 → `git worktree prune && git worktree add /private/tmp/maru-day12-integration feature/b-day13-integration`) |
| 최신 통합 브랜치 | `feature/b-day13-integration @ 6c240ee` (origin push 완료) |
| ADR-0010·0011 계약 | `feature/contract-final-layout-approval` (push 완료). ADR 2개 + 계약(59 ops / 32 types, WS `finalRequest.changed`) + 생성 타입. A·B 승인 완료(Accepted), 통합 브랜치에 병합됨 |
| ADR-0010·0011 서버 | `feature/b-final-layout-approval` (push 완료, 통합 브랜치 + 계약 브랜치 병합 위에 구현). 통합 브랜치에 병합됨. EC2 배포는 아직 |
| 원본 폴더 | `/Users/ialim/Desktop/3_2/CloudComputing/MARU/MARU_project` = 옛 `feature/b-ops-cloudwatch` + 남의 미커밋 수정. **여기서 개발·커밋 금지**, 미커밋 파일 보존 |
| Python | 원본의 `backend/.venv/bin/python`을 worktree 루트에서 `PYTHONPATH=backend`로 사용 |
| Node | 24.22.3 (`~/.nvm/versions/node/v24.22.3`), npm 11.19.1 |
| 생성 타입 | `frontend/scripts/generate-contracts.py .`로만 재생성. 계약 검사 `tools/check_contracts.py` (현재 54 ops / 30 types) |
| Alembic head | 통합 브랜치 `b9d3e5f7a1c2`, 서버 브랜치 `c0a1f2e3d4b5` (`backend/tests/test_storage.py`에 head가 고정돼 있으니 migration 추가 시 같이 수정) |

### 0.3 11/26 이후 완료된 것 (6c240ee에 모두 포함)
- ADR-0002 조각 감상 목표, ADR-0003 시안 이름 변경, ADR-0004 로그인 429, ADR-0005 PDF 보고서.
- WS 서버 종료 예외 수정(§9-C 해결), 관측/시뮬레이션 히트맵 단위 정렬, 지표 키 수정, 실패 run S3 정리, AT-19·CloudWatch 검증 도구.
- **ADR-0006 P2**: 채팅(`/api/exhibitions/{id}/chat/messages` + WS `chat.message`), 작품 검토, 영상 작품, 시안 조명. A P2 화면 연결.
- **ADR-0007/0008 리플레이**: 엔진 `maru-a-star-1.3.0`, 첫 반복 리플레이 기록, 분석 탭 리플레이 화면(B가 예외로 구현). 외곽 벽 작품이 방 안쪽을 보도록 수정.
- **분석 화면 재구성(ADR-0008 추가 절)**:
  - 결론 문장과 카드(`comparison.ts`, `ConclusionSummary.tsx`), 작품별 방문율 비교, 실제 관람 기록 비교(접힘), "자세한 정보" 접힘.
  - 표본 경로 체크박스 제거(경로 JSON 링크는 유지). 리플레이는 최종 결과로 열리고 "새로 하기" 버튼.
  - 마지막 실행 기억: localStorage `maru:last-run:<userId>:<exhibitionId>`. 서버에 다시 확인하고, 403/404면 기억을 지움.
- **ADR-0009**: `Artwork.description`(최대 400자), **작품별 승인 폐지**(업로드 즉시 approved, 기존 pending/rejected도 migration에서 approved). 검토 API는 계약 호환용으로만 남김.
- A 브랜치 병합: `a-sidebar-slide`, `a-manage-sheet-summary`, `a-catalog-card-menu`, `contract-artwork-description`.
- **6c240ee 검사 결과**:
  - backend 218 passed, 2 xfailed; contracts PASS.
  - frontend npm ci·typecheck·build 성공, unit 40.
  - e2e 25, auth 3, ws 4, cross-editor 1, 3d 4, 2d 3, integration 8, p1 8, p2 5 모두 통과.

### 0.4 EC2 현재 상태
- 배포: **아래 §0.5 위 'EC2 배포(2026-12-19 밤)' 줄이 최신**. 그 전은 6c240ee (backend + contracts + frontend + migration `b9d3e5f7a1c2`).
  - 배포 기록: `/opt/maru/deployment-manifest-adr0009.json`.
  - 백업: `/var/lib/maru/backups/pre-adr0009/` (DB + manifest + S3 키 90개).
  - 롤백 디렉터리: `/opt/maru/.rollback/adr0009-20261219T035426Z`.
- 배포 후 확인: 행 수 변화 없음, pending 1건이 approved로 바뀜, integrity ok, health 200.
- 최근 public IP **`54.221.59.214`** (Lab 재시작마다 바뀔 수 있음). SSH는 §7과 같은 키·`HostKeyAlias=ec2-52-201-229-193.compute-1.amazonaws.com`·StrictHostKeyChecking=yes로 접속.
- **배포 절차**(매번 같은 방식):
  1. 해시 확인 → `verify_recovery.py snapshot` 백업.
  2. `/opt/maru/.rollback/<tag>-<UTC>`에 기존 파일 보관.
  3. 파일은 `install -m 644`, 프론트는 `dist.new`를 `dist`로 교체.
  4. maru 계정으로 `/etc/maru/maru.env`를 읽어 `alembic upgrade head`.
  5. `systemctl restart maru-api maru-worker` → 확인 → `/opt/maru/deployment-manifest-<tag>.json` 작성.
- Cloudflare 임시 터널:
  - 실행: `nohup cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8080 > /tmp/cloudflared.log`.
  - 주소가 바뀌면 S3 CORS를 그 origin으로 갱신한다(maru 계정 + env 파일 + boto3).
  - 12/19 주소: `https://somebody-rip-beautiful-sellers.trycloudflare.com`. **켜져 있으면 외부에서 접속 가능하다.** 사용자가 "끝"이라고 하면 끄고, 사용자가 EC2 Stop → End Lab을 한다.

### 0.5 다음 할 일 (순서대로)
> **2026-12-19 저녁 갱신**: 아래 1·2번의 계약과 B 서버는 구현을 마쳤다(위 표의 두 브랜치). 사용자 결정:
> 대기 요청은 여러 개(시안마다 1개), 요청 뒤 배치가 바뀌면 승인 차단(`LAYOUT_CHANGED`), WS 이름 `finalRequest.changed`,
> 승인 요청은 처음부터 보고서(`FinalLayoutRequest.report`)와 함께 받는다. 보고서 완료는 WS가 아니라 목록 `GET` 재조회로 확인한다.
> migration `c0a1f2e3d4b5`(테이블 2개 추가). 외부 AI는 기본 꺼짐(`MARU_REPORT_PROVIDER=none`). Gemini 실제 호출은 사용자 키로 로컬에서 확인했다(모델 `gemini-3.5-flash-lite`, 가짜 데이터 1회). 키는 53자 형식이고 EC2에는 아직 넣지 않았다.
> 검사: backend 249 passed, 2 xfailed; contracts PASS; frontend npm ci·typecheck·build·unit 40 통과(E2E는 화면 변경이 없어 돌리지 않음).
> **A 승인 후(2026-12-19 밤)**: A가 계약을 승인했다(사용자 전달). 두 브랜치를 통합 브랜치에 병합했다(병합 커밋 1ebda14 이후가 최신).
> 병합 후 검사: backend 249 passed, 2 xfailed; contracts PASS; frontend typecheck·build·unit 40; e2e 25, integration 8, p1 8, p2 5, ws 4 통과
> (`MARU_BROWSER_CHANNEL=chrome`, `PYTHON=<원본 venv python>` 필요. E2E가 `frontend/docs/test-results`를 덮어쓰므로 끝나면 `git checkout`으로 되돌린다).
> **ADR-0012(2026-12-19 밤, 통합 86abc38)**: 3D 꾸미기를 B가 예외로 구현해 통합 브랜치에 병합했다. 관람 화면: 주광 그림자·작품 스포트라이트·액자·광택 콘크리트 바닥·층고 4.6m 천장. 사용자 결정으로 "전시장 조명 끄기" 버튼은 없앴고, 편집 화면 3D에도 같은 조명을 보여 준다(천장·조명 기구·바닥 반사 제외). 서버·계약 변경 없음. unit 45, e2e 25·integration 8·p1 8·p2 5·3d 4·ws 4·2d 3 통과.
> **ADR-0014(작품 조명; 처음 번호는 0013이었고 A의 포스터 ADR-0013과 겹쳐 바꿈. 2026-12-19 밤, A 승인 완료 — 통합 브랜치에 병합함)**: 편집자가 작품 스포트라이트 색·밝기를 시안별 조명에 저장한다. 계약 `feature/contract-lighting-spot`(`Lighting.spot {color, intensity 0~3}` 선택 필드 1개, 경로·WS 그대로), 구현 `feature/b-lighting-spot`(서버 + 조명 설정 패널 항목 2개). DB 변경 없음. 조명 저장 응답이 직전 값을 돌려주던 오류도 같이 고쳤다. backend 250 passed, 2 xfailed; contracts PASS; unit 45; e2e 25·p1 8·p2 5·integration 8·3d 4·ws 4·2d 3 통과. 같은 날 관람 화면 키보드 이동이 사파리에서 안 되던 문제도 고쳤다(마우스 잠금 대상이 캔버스를 감싼 요소일 때도 이동 허용, 사용자가 사파리에서 확인).
> **ADR-0013 전시 포스터(A 제안, 2026-12-19 밤)**: `PATCH /api/exhibitions/{id}`의 `posterAssetId`(지정/`null` 제거/생략 유지)와 전시 응답의 `posterUrl`(10분 presigned). 서버는 `feature/b-exhibition-poster`, A 화면은 `feature/a-manage-detail`(전시 상세 관리, 승인 요청 카드 포함). 둘 다 통합 브랜치에 병합. migration 없음. 예전 포스터 S3 객체는 지우지 않는다.
> **분석 화면 "실제 관람 기록과 비교" 재설계(2026-12-19 밤, ADR-0008 범위)**: 히트맵 두 장 대신 결론(겹치는 정도 %, 2m 구역 기준), 벽·입구·작품 번호가 있는 평면도 두 장(1m 칸, 지도별 색 기준), 작품 앞 2m에 머문 비율 막대(실제/예측). 계산은 `frontend/src/features/analysis/observation.ts`. 관람 10명 미만이면 "참고용"으로 표시. 서버·계약 변경 없음. 히트맵 전체에 방 테두리도 추가.
> **카탈로그 미배치 표시(2026-12-19 밤)**: 열려 있는 시안에 놓이지 않은 작품 이름 옆에 벽돌색 점(`EditorWorkspace.tsx` 1줄 + CSS 1줄). A 화면이지만 사용자(B) 지시로 B가 넣고 병합했다.
> **관람 작품 확대 보기(2026-12-19 밤)**: 관람 중 작품을 누르면 전체 화면으로 작품만 보인다(뒤 전시장 흐림, 위에서 떨어지는 조명, 아래에 제목·종류·크기·설명). 사진·회화는 휠/＋－/끌기로 확대·이동, 입체는 받침대 위에서 돌려 본다. `features/visitor/ArtworkCloseup.tsx` 신규 + `PublicExhibitionPage.tsx` 대화상자 내용 교체 + CSS. A 화면이지만 사용자(B) 지시로 B가 만들었다. 통합 브랜치에 병합됨. 닫기는 A 결정(0beac6b)에 맞춰 우상단 ×(와 Esc)만 둔다.
> **A `a-exhibition-preview` 병합(2026-12-19 밤)**: 관리 시트의 3D 미리보기, 전체 화면 관람 입장(ImmersiveStage), 터치 조작 제거, 헤더 참여자 표시, 카탈로그 6개 페이지. 충돌은 `PublicExhibitionPage.tsx`(A 구조 + 확대 보기), `EditorWorkspace.tsx`(A 것 + 미배치 점), `v3.css`(둘 다), 생성 타입(재생성)으로 풀었다. 편집자 미리보기(`ExhibitionPreview.tsx`)의 작품 정보도 관람객과 같은 확대 보기(`ArtworkCloseup preview`)로 바꿨다. `a-floating-chat`도 병합(채팅이 화면 위에 뜨는 버튼으로 바뀜; `v3.css`의 `.v3-chat` 줄은 통합 쪽 유지). A 테스트 3건을 사용자(B) 지시로 고쳤다: `catalog-sidebar` 블록 높이 595 고정값 → 두 창 높이가 같은지 비교, `editor.spec` 벽 끌기 10.01 고정값 → 화면에 찍힌 값(±0.02)과 저장·재조회 값 일치(둘 다 글꼴에 따라 픽셀이 달라져 이 맥에서 실패하던 것), `catalog-sidebar` 채팅 블록 간격 검사 → 떠 있는 채팅으로 대체. 이후 A가 벽 끌기 테스트를 직접 고쳐 올려(cdd2edb) 그 테스트는 A 것으로 바꿨다. `a-chat-summary`도 병합: 채팅 요약 화면만 있고 서버는 없음(버튼은 "서버 연결 대기" 안내). (ADR 번호와 서버는 아래 줄 참고.) 미리보기 테스트(`exhibition-preview.spec.ts`)의 준비 대기 20초는 GPU 없는 이 맥에서 25초쯤 걸려 35초로 늘렸다.
> **EC2 배포(2026-12-19 밤, UTC 14:10)**: 통합 `d28e625` 배포 후 `608b123`(AI 문장의 '비안'→'B안' 복원)과 작품 변경 알림 수정까지 반영. migration `c0a1f2e3d4b5`·`d2e4f6a8b0c1` 적용, 백업 `/var/lib/maru/backups/pre-chat/`, 롤백 `/opt/maru/.rollback/chat-20261219T140955Z`, 기록 `/opt/maru/deployment-manifest-chat.json`. 사용자가 Gemini 키를 `/etc/maru/maru.env`에 넣었고(`~/set-gemini-key.sh`로 입력, 53자) 서버에서 AI 요약 호출 성공을 확인했다. public IP `50.17.156.65`, 터널 `https://correction-joined-bugs-tanks.trycloudflare.com`(켜져 있음 — 사용자가 "끝"이라고 하면 끈다).
> **통합 최신 = 7e12585 (2026-12-20 00시대)**: 벽 좌표 칸 이름(`GeometryEditor.tsx`, B가 사용자 지시로 변경), A의 `a-propose-from-chat`(시안 제안은 채팅 요약의 "시안 제안하기"에서만 시작) 병합. 운영 서버 프론트도 이 커밋 빌드로 교체(기록은 `deployment-manifest-chat.json`의 sourceCommit). 남은 것: 사용자·A 확인 후 main PR.
> **통합 최신 = 7c9f600 + 문서 (2026-12-20, ADR-0017 Accepted)**: `PUT …/final-layout`의 `layoutId: null`로 확정 풀기(공개 중 409 PUBLIC_LOCKED, 대기 요청 유지), 관리의 최종 시안에 "선택 안 함"(B가 사용자 지시로 `ExhibitionPage.tsx` 수정). 검증: backend 272 passed/2 xfailed, contracts PASS, typecheck/build, 단위 54, final-requests 브라우저 6(전체 브라우저·실서버는 재실행 안 함). **운영 배포 완료(2026-12-19T16:44Z)**: 기록 `/opt/maru/deployment-manifest-clear.json`, 백업 `/var/lib/maru/backups/pre-clear-20261219T164322Z`, 롤백 `/opt/maru/.rollback/clear-20261219T164322Z`.
> **통합 최신 = 0bde53d + 문서 (2026-12-20)**: A의 `a-exhibition-delete`(관리 시트 전시 삭제 화면) 병합. 사용자 선택으로 축소 검증: typecheck/build, 단위 54, 삭제 테스트 브라우저 4 + 실서버 1 통과(나머지 브라우저 테스트는 이번에 재실행 안 함). **운영 배포 완료(2026-12-19T16:35Z)**: 백엔드 4파일+계약 2파일+프론트 dist, 마이그레이션 없음. 기록 `/opt/maru/deployment-manifest-delete.json`, 백업 `/var/lib/maru/backups/pre-delete-20261219T163456Z`, 롤백 `/opt/maru/.rollback/delete-20261219T163456Z`. 확인: 서비스 active, /health 200, 비로그인 DELETE 401.
> **통합 최신 (2026-12-20, ADR-0016 Accepted)**: 계약 `feature/contract-exhibition-delete`(`DELETE /api/exhibitions/{id}` 204, ws.protocol close 4404, 62 operations) + 서버 `feature/b-exhibition-delete` 병합. 새 전시는 `finalLayoutId=null`로 시작, 소유자만 비공개 전시 영구 삭제(하위 행은 코드가 순서대로 삭제, S3는 확정 뒤 best-effort, 실패는 `exhibition_objects_orphaned` 로그), worker는 삭제된 run을 건너뜀. 마이그레이션 없음. 검증: backend 271 passed/2 xfailed, contracts PASS, typecheck, p2 7, integration 9, p1 7(실서버 테스트 3곳을 새 규칙에 맞게 수정). **운영 서버에는 아직 배포 안 함**(사용자 확인 필요). 삭제 화면은 A가 붙일 차례.
> **통합 최신 = 3e56c16 (2026-12-20)**: 사용자 지시로 B가 A 영역 수정 — "시안 제안하기"가 열린 시안이 확정본이면 사라지던 것을 고쳤고(확정 안 된 시안이 하나라도 있으면 표시), 요청 창에서 시안을 여러 개 골라 시안마다 요청 1건씩 보낸다(`FinalLayoutRequests.tsx`, `ExhibitionPage.tsx`, 테스트 `final-requests.spec.ts`). 서버·계약 변경 없음. 운영 프론트 교체 기록 `/opt/maru/deployment-manifest-pick.json`, 롤백 `/opt/maru/.rollback/pick-20261219T153132Z`. 검증: typecheck/build, 단위 54, 브라우저 60, p2 7. A에게 알려야 함.
> **작품 변경 알림(2026-12-19 밤)**: 다른 계정이 쓴 작품 제목·설명이 새로고침 전까지 안 보이던 문제. 작품 등록·수정·삭제 뒤 서버가 `artwork.reviewed`(계약 payload 그대로)를 방송하고, 화면은 이미 이 이벤트에 scene을 다시 읽는다. 전용 이벤트를 새로 만들지 않아 계약 변경 없음.
> **채팅 요약 서버(ADR-0015, 2026-12-19 밤)**: A 제안(처음 번호 0014)을 사용자(B)가 승인. 조명 ADR-0014와 겹쳐 계약 브랜치에서 **ADR-0015**로 바꾸고 B 결정(전시당 24시간 20회, `chatSummaryId` 처리 방식)을 문서 끝에 적었다. 계약 `feature/contract-chat-summary`(operation 61개·타입 33개), 서버 `feature/b-chat-summary`: `POST/GET …/chat/summaries(/latest)`, `services/chat_summary.py`, worker가 시뮬레이션 → 채팅 요약 → 보고서 순으로 처리, 승인 요청 `chatSummaryId`는 채팅 원문 대신 그 요약을 쓴다. **migration `d2e4f6a8b0c1`(테이블 `chat_summaries` + `final_request_reports.chat_summary_id`) 추가 — 배포 때 `c0a1f2e3d4b5`와 함께 적용.** 화면 연결은 A가 9baa519로 끝냈고(통합 브랜치에 병합), 실제 서버·worker로 요약 → 시안 제안까지 가는 검사 `tests/v3/p2-server-browser/chat-summary-server.spec.ts`를 B가 추가했다. A의 사이드바 아이콘(`a-sidebar-icons`)도 병합. **남은 것은 EC2 배포와 Gemini 키뿐.**
> **남은 일**: A 화면(아직) → EC2 배포(운영 migration `c0a1f2e3d4b5`은 사용자 확인 + 백업, `/etc/maru/maru.env`에 Gemini 키) → 실제 화면에서 보고서 확인 → AT-20.

1. **ADR-0010 최종 시안 승인 요청(요청 → 승인/반려)** — 사용자 결정 사항:
   - "작품별 승인은 필요 없고, **최종 시안 승인**이 필요하다."
   - 진행 순서:
     1. 초안 `docs/ADR/ADR-0010-final-layout-approval.md`(db74ba9)를 사용자에게 보여주고 push한다.
     2. A 동의를 받는다.
     3. 같은 브랜치에서 계약을 원자 수정한다(openapi 54→58 ops, domain 30→31 types, ws 1줄). 이어서 생성 타입을 재생성한다.
     4. B 서버를 구현한다(테이블 `final_layout_requests` migration, API 4개, WS `finalRequest.changed`, 테스트).
     5. A 화면 → 통합 → EC2 배포.
   - A와 정할 점:
     - 전시당 대기 요청을 1개로 제한할지;
     - 요청 뒤 배치가 바뀌면 승인을 막을지(`LAYOUT_CHANGED`);
     - WS 이벤트 이름.
2. **ADR-0011 AI 보고서**(사용자 요청 2026-12-19). 최종 시안 승인 요청에 AI 요약 보고서를 붙여 owner가 보고 승인/반려하게 한다.
   - 입력:
     - 전시 채팅;
     - 시뮬레이션 지표·작품별 방문율;
     - 실제 관람 기록 비교. 관람객 데이터는 **집계값만** 보내고 개별 동선은 보내지 않는다.
   - **서비스용 LLM은 무료여야 한다**(사용자 결정. 개발 도구로서의 Fable과는 별개).
     - 추천 1순위: Google Gemini API 무료 등급(Flash).
     - 예비: Groq 무료 등급.
     - Learner Lab Bedrock은 콘솔에서 실제 호출해 보기 전에는 사용 가능하다고 단정하지 않는다.
     - EC2에 모델 직접 설치(Ollama)는 사양 부족으로 비추천.
     - 무료 한도와 약관은 자주 바뀐다. 무료 등급 입력이 서비스 개선에 쓰일 수 있다는 점은 구현 전에 최신 약관으로 확인한다.
   - 설계 원칙:
     - 보고서 생성기 인터페이스 하나 뒤에 제공자를 설정값으로 교체할 수 있게 한다.
     - 백그라운드 작업으로 실행한다(시뮬레이션 worker 방식).
     - AI가 실패하거나 한도를 넘으면 기존 규칙 기반 결론 문장으로 기본 보고서를 만든다. 승인 절차가 AI 때문에 멈추면 안 된다.
     - **AI는 문장만 쓰고, 숫자는 서버 계산값을 그대로 표시한다.**
     - 채팅이 외부로 나간다는 고지가 필요하다.
     - 키는 EC2 `/etc/maru/maru.env`에만 둔다. 커밋하거나 채팅에 붙여넣지 않는다.
     - 테스트에서는 AI 호출을 가짜로 대체한다.
   - 규모(대략):
     - 계약 ADR 반나절;
     - B 서버 1~2일(보고서 테이블·생성 작업·API 2개 정도);
     - A 화면 1일(승인 화면의 보고서 패널).
   - 진행 순서: ADR-0010 다음. 초안을 쓰고, A·B 합의 후 구현한다. Gemini 키는 사용자가 Google AI Studio에서 직접 발급한다.
3. A에게 통합 `6c240ee`를 pull하라고 알리기(외부 메시지는 사용자가 직접 보냄).
4. **AT-20**: 외부 두 기기(맥북 + 갤럭시북, 다른 계정 초대) HTTPS/WSS 협업. 절차는 `docs/AWS_RUNBOOK.md` "Day 13~15 EC2 세션 절차", 현황은 `docs/AT_STATUS.md`.
5. main 병합 PR: Contributors는 기본 브랜치(main)만 집계한다. 현재 main에는 초기 커밋만 있다. A(저장소 소유자) 합의 후에만 진행한다.
6. 선택: 서버 실행 목록 API(계약 ADR 필요). 지금은 마지막 실행을 localStorage로만 기억한다.

### 0.6 완료 보고 전 필수 검사
- 백엔드: worktree 루트에서 `PYTHONPATH=backend <원본 venv python> -m pytest -q`, `tools/check_contracts.py`.
- 프론트: `npm ci && npm run typecheck && npm run build`, `npm test`. 바뀐 영역의 E2E(`test:e2e*`)도 돌린다. 포트를 공유하므로 동시에 실행하지 않는다.
- 이 기록 없이 "완료"라고 보고하지 않는다.

## 1. 먼저 알아야 할 현재 상태 (2026-11-26 기록)

- **최신 개발 기준:** `feature/b-day12-worker`.
  이 인수인계 작성 직전 코드·결과 HEAD는 `8cd17b1628870e80ef10f9c0068cabd73bfe82c7`.
  이 문서를 추가하는 후속 커밋은 문서만 바꾼다. 실제 최신 HEAD는 `git rev-parse HEAD`/원격으로 확인한다.
- **현재 깨끗한 작업 디렉터리:** `/private/tmp/maru-day12-worker`.
- **원본 프로젝트는 다른 구버전 브랜치이며 미커밋 수정이 있다.** 그곳을 최신 개발 코드로 실행/커밋하지 말 것.
- Day 8 A+B 통합 완료 기준: `feature/b-day8-integration @ bb0f5041fe7fc86474910fed66a418ba86954357`.
- B Day 12 worker의 **실제 EC2/SQLite/S3 검증은 통과**했다. t3.small 100명×2안×10회 엔진 계산 7.208초.
- **프로젝트 전체 완료는 아니다.** A의 wall 드래그 표시 정합성, 실제 비교/도면 보정 UI,
  Day 9~10 외부 두 기기 최종 수용 증거 등은 별도 미완료다.
- EC2는 기존 archive 배포 + worker unit/검증 도구 추가 상태다.
  **현재 Git 브랜치 전체가 EC2에 배포된 것은 아니다. Day 11 OpenCV 변경은 EC2 미배포다.**
- 사용자에게 마지막으로 EC2 Stop → End Lab을 안내했으나, 그 뒤 실제 중지 완료 답변은 아직 없다.
  마지막 도구 확인 시 API/nginx/worker는 모두 active였다. 임의로 중지/삭제하지 않았다.

## 2. 읽을 파일 순서

### 필수: 첫 시작에 읽기

1. **이 파일** — 전체 현황/계속할 위치/금지 사항.
2. `AGENTS.md`, `MARU_MASTER_PLAN_v3.md` — 담당 범위, 좌표 수식, 일정/AT 수용 기준.
3. `contracts/openapi.yaml`, `contracts/domain.schema.json`, `contracts/ws.protocol.md` — 실제 wire 계약.
4. `docs/DAY12_B_WORKER.md`, `docs/test-results/day12-ec2/README.md`, `summary.json` — 최신 실서버 증거.
5. `docs/AWS_RUNBOOK.md` — 실제 설치 경로, 현재 단일 worker unit, 재시작/정지 절차.
6. `docs/DAY11_B_FLOORPLAN.md`, `docs/test-results/AT-13.md` — 로컬 도면 분석 수정 및 미배포 범위.

### 해당 작업을 이어갈 때 추가로 읽기

| 목적 | 문서 |
| --- | --- |
| A+B Day 8 통합/기본 검사 | `docs/B_DAY8_INTEGRATION_RESULTS.md`, `docs/DAY8_FINAL_INTEGRATION_HANDOFF.md` |
| Mac 재검증·배치 API | `docs/DAY8_MAC_RECHECK_AND_API_READINESS.md` |
| 최초 실제 회원/전시 흐름 | `docs/LIVE_EXHIBITION_SMOKE_RESULTS.md` 및 `docs/test-results/live-exhibition-final/` |
| B 3D 서버 검증 | `docs/DAY8_3D_SERVER_VERIFICATION.md` |
| B 실제 다중 사용자 WS | `docs/DAY8_WS_COLLABORATION_RESULTS.md` 및 `docs/test-results/day8-ws-collaboration/` |
| A 전체 구현 | `frontend/docs/TEAM_A_RESULTS.md`, `frontend/docs/TEAM_A_INTEGRATION.md` |
| A 실제 2D/3D/협업 | `frontend/docs/TEAM_A_DAY8_2D_SERVER.md`, `TEAM_A_DAY8_3D_SERVER.md`, `TEAM_A_DAY8_WS_COLLABORATION.md` |
| A 마지막 preview 수정/교차 협업 | `frontend/docs/test-results/day8-cross/REPORT.md` |
| AWS 초기 생성 이력 | `docs/DAY9_10_B_DEPLOYMENT_STATUS.md` — **오래된 선두 상태보다 이 인수인계 및 최신 EC2 결과 우선** |
| 기존 A*/로컬 성능/복구/출력 | `docs/test-results/AT-14.md`, `AT-15.md`, `AT-19.md`, `AT-18.md` |
| 계약 합의 필요 항목 | `docs/ADR/ADR-0001-contract-gaps-proposal.md` |

원본 프로젝트에만 있는 `docs/HANDOFF_TO_SOL.md`, `docs/B_CONTINUATION_REVIEW.md`는
**2026-11-18 초기 기록**이다. 전체 B 기능·초기 계약 검토의 역사 참고용이며 현재 HEAD/배포 현황이 아니다.
사용자 제공 `/Users/ialim/Downloads/TEAM_A_RESULTS.md`보다 최신 통합 브랜치의 A 문서/증거를 우선 대조한다.

## 3. 공통 기준과 유지해야 할 결정

확정 ZIP: `/Users/ialim/Desktop/3_2/CloudComputing/MARU/MARU_v3_team_contract.zip`.
이번 문서 작성 시 현재 브랜치의 기획서/AGENTS/contracts/fixtures **12개 파일을 ZIP과 바이트 비교해 일치** 확인.

- 우선순위: MASTER PLAN → OpenAPI → domain schema → WS protocol → 기존 UI 디자인 참고.
- B: `backend/**`, `infra/**`, AWS/DB/OpenCV/simulation/관련 문서.
- A: frontend UI/2D/3D/WS client. **B가 임의로 A 제품 코드를 수정하지 않는다.**
- `contracts/**`, `fixtures/**`는 사람 2명 승인/전용 브랜치 합의 없이 수정하지 않는다.
  생성 타입 `frontend/src/lib/api/generated/**`도 직접 수정 금지.
- 2D/3D는 같은 SQLite `Artwork`/`Placement`, 같은 REST PUT을 사용한다. 별도 3D 배치/퍼센트 좌표 저장 금지.
- wall은 wallId/offsetM/centerYM/side, floor는 xM/zM, 단위는 meter.
- owner/edit/view, 공개 상태 편집 잠금, 모든 시안의 벽 참조 보호, TTL/expectedVersion은 서버에서도 검사.
- 실제 도면 크기는 사용자가 입력한다. 이미지에서 물리 크기를 추측하지 않는다.
- public S3/키 커밋/IAM 권한 우회 금지. Learner Lab 권한은 실제 성공·실패로 판단한다.
- develop/main 병합, force push, reset/rebase/기존 브랜치 삭제/이력 재작성 금지.
  기존 누적 이력을 보고 feature/b-* 또는 fix/b-*에서 일반 merge/의미 있는 커밋·정상 push.
- 이미 구현·검증된 기능은 재개발하지 않는다. 무의미한 전체 테스트 반복 대신 변경 관련 검사를 선택한다.
  테스트 통과와 AT 전체 통과, 로컬/실서버/실제 S3/UI 검증을 구분한다.
- 사용자 사용량을 고려해 설명은 짧게, 수동 작업은 필요한 단계만. SSH로 할 수 있는 일은 직접 수행한다.
  비밀번호/키/토큰을 채팅으로 요청하지 않는다.

## 4. Git 구조 — 가장 먼저 확인할 것

### 현재 누적 기준

| 기준 | SHA / 의미 |
| --- | --- |
| Day 8 A+B 최종 | `bb0f5041fe7fc86474910fed66a418ba86954357` |
| Day 9 배포 준비 | `5a3a26ea778d6a6528cc5785e6564caba81cbd55`, Day 8 위 설정/문서 |
| Day 11 도면 분석 | `e8afd066917ced5b58ce0c37c2bc90a378da4bae`, Day 9 위 누적 |
| Day 12 로컬 준비 | `330e65652da9820c62281dbaff196e621ee0a5ca`, Day 11 위 누적 |
| Day 12 실제 EC2 증거 | `8cd17b1628870e80ef10f9c0068cabd73bfe82c7`, 최신 코드/증거 기준 |

`feature/b-day12-worker`에는 앞선 Day 8/9/11이 이미 들어 있다. 같은 변경을 다시 merge/cherry-pick하지 않는다.
Day 12 PR만 보고 싶으면 base를 `feature/b-day11-floorplan`으로 둔다.
브랜치 이름이 Day 12라고 서버에 그 브랜치 전체가 배포됐다고 판단하지 않는다.
이번 작성 전 fetch 완료, Day 12 로컬/원격 모두 `8cd17b1`로 일치했다.

### 원본 worktree — 보존 필요

경로 `/Users/ialim/Desktop/3_2/CloudComputing/MARU/MARU_project`.
브랜치 `feature/b-ops-cloudwatch @ 86c84e9dec0c7eaacfb639ffd36d7d93c2e56acf`.

기존 tracked 미커밋 12개:

```text
.gitignore
backend/app/api/assets_artworks.py
backend/app/api/exhibitions.py
backend/app/api/floorplans.py
backend/app/api/geometry_layout.py
backend/app/api/invitations.py
backend/app/api/visits.py
backend/app/main.py
backend/app/schemas.py
backend/app/security.py
backend/app/ws/hub.py
backend/tests/test_api.py
```

기존 untracked 5개: `.DS_Store`, `docs/B-branch-manifest.json`, `docs/B-combined-operation-evidence.json`,
`docs/B_CONTINUATION_REVIEW.md`, `docs/HANDOFF_TO_SOL.md`.
별도로 **이 최신 인수인계 파일의 편의 복사본**을 원본 `docs/HANDOFF_TO_CLAUDE.md`에 추가한다.
편의 복사본 외 기존 미커밋 내용은 보존한다. 최신 구현은 `/private/tmp/maru-day12-worker`에서 읽는다.

local develop `21d84c3f2773f78f34ce108aaa63310a1021565a`,
origin/develop `2182344ecb77edb31d91ea2e32f90022c4cde8dd`로 이력이 다르다.
main/origin main은 `15f1c58c5f900bdd59865e0891ffed6f1ec8a119`.
이 차이를 임의 reset/force로 정리하지 않는다.

과거 `/private/tmp/maru-day8-integration` 등 다수 worktree는 디렉터리가 사라져 Git에서 prunable로 보인다.
자동 prune/삭제하지 않는다. 현재 경로 존재 여부부터 확인한다. 원본 backend venv는 재사용 가능했다.

### 초기 B 브랜치와 수정 통합

초기 6개는 순서대로 누적: `feature/b-core-api cf7035d` → `feature/b-floorplan-analysis 8d31889`
→ `feature/b-simulation 247802f` → `feature/b-guest-visits dadba87`
→ `feature/b-observations-export f88b3d6` → `feature/b-ops-cloudwatch 86c84e9`.

후속 `fix/b-rest-contract 9b40534` → `fix/b-ws-contract e46b624`에는 앞선 6개와 REST 수정이 포함됐다.
통합은 `fix/b-ws-contract` → `fix/b-storage-verification f15a8f1`
→ `fix/b-simulation-ticks d7c3a4d` → `fix/b-export-verification e346495` 순서로 이력을 보존했다.
B 단독 통합 완료 SHA는 `e873999c01e69b25ae14875c4d20f6144706bcef`.

### A+B 통합 이력 요약

| 원래 작업 | 반영 내용 / 기록 기준 |
| --- | --- |
| A 기존 P0·Node24·auth | A 누적 프론트와 `fix/a-auth-csrf-flow 6c8547b` 반영. 가입/로그인 전 CSRF 조회 금지 문제 해결. 중복 구현 금지 |
| `fix/a-3d-placement-readiness b241cc6` | 3D raycast 전 비동기 잠금/초안 준비 대기 테스트 수정 |
| `feature/b-live-exhibition-smoke 2d94ec9` | 실제 회원/전시/시안 저장·재조회 도구와 증거. 제품 변경 없음 |
| `feature/b-placement-api-readiness a4a46f0` | A/B 독립성과 B에만 참조된 벽 보호 회귀 보강, 이후 통합 `83a3e8d` |
| `fix/a-day8-2d-server 2669646` | 실제 2D UI 2개·HTTP 21건. 일반 merge, 제품 변경 없음 |
| `feature/b-3d-server-verification 6920c48` | wall/floor 실제 서버 데이터 검증. 통합 `7cd6819` |
| `fix/a-day8-3d-server 2856c9c` | 실행 코드 `a65e2dd`, 실제 3D UI 4개·HTTP 26건, 로컬 저장소 대역 |
| `feature/b-live-ws-collaboration 4a152be` | 두 사용자 B 서버 검증. 통합 `4cd66ca` |
| `fix/a-day8-invite-route 041a79d` → `fix/a-day8-ws-collaboration c6ee300` | 실제 초대 URL `/invitations/accept?token=…` 및 2D↔2D 협업. 후자 하나만 일반 merge, 검증 checkout `e3a12cb` |
| `feature/b-day8-final-verification 8a66927` | 기본 검사 증거 통합, 이후 기준 `d84757c` |
| `fix/a-day8-cross-editor 72144b0` | 실행 코드 `d4c0ed2013c8135989fafa08199c5d9464100e60`. 마지막 preview 누락 수정·교차 E2E. 최종 일반 merge `bb0f5041` |

기존 6개/하위 A 브랜치 재병합이나 cherry-pick은 하지 않았다.
**`origin/feature/a-day10-integration @ 2aba086`은 현재 HEAD의 조상이 아니며 미병합이다.**
이를 사용자 지시 없이 가져오지 않는다. A의 추가 wall 드래그 수정 브랜치는 아직 제공/확인되지 않았다.

## 5. 전체 구현 현황

| 영역 | 구현과 검증 / 현재 한계 |
| --- | --- |
| 기반 | FastAPI/Pydantic/SQLAlchemy/SQLite WAL/Alembic. REST 47 operation. 실제 EC2 API 기동 |
| 인증 | Argon2 비밀번호, 세션 쿠키, 회원가입/로그인/me/logout, CSRF. A 로그인 전 CSRF 오류 수정 통합 |
| 전시·권한 | owner/edit/view, 초대 1회/만료, 멤버 변경/삭제, 공개 잠금/finalLayout. **owner 양도 API는 없음** |
| 공간·시안 | 외곽 4벽/door 기본값, geometry 버전, 시안 생성·복제·삭제·A/B 독립. 모든 시안의 wall 참조 보호 409 |
| 파일·작품 | private S3 presign/complete/read, MIME·서명·크기 검사, GLB 외부 참조 거부, 작품 등록·제목 PATCH·미배치 DELETE |
| 배치 | 같은 wall/floor Placement, 공간/문/작품 충돌, version CAS, 잠금 토큰. 실제 API 저장·새로고침 값 유지 확인 |
| WS | presence/subscribe, 작품 잠금 acquire/renew/release, preview/commit, TTL·재연결·권한 회수. 단일 Uvicorn worker |
| OpenCV | 후보 검출/병합/bbox 미터 투영. Day 11 adaptive threshold/morphology 보완. **로컬만, EC2 미배포** |
| 시뮬레이션 | Python 독립 worker/DB queue, 4방향 A*, 0.5초 tick·혼잡/대기/체류/퇴장, 공통 seed 프로필·A/B 비교·진행/결과. 실제 EC2/S3 검증 완료 |
| 게스트 | 명시적 동의 visitToken, public 확정 scene, 위치·열람 이벤트, 종료/철회. 기존 서버 검증, 배포 UI 전체 수용 아님 |
| 분석·출력 | 관측/시뮬레이션 비교, 선택 시안 CSV/JSON. A/B 실제 배치 출력·finalLayout 불변 로컬 증거 |
| 운영 | 보안 로그 allow-list, Runbook, migration·일관 백업/복구 로컬 검사, API/worker systemd. CloudWatch 실제 로그 수집은 미확인 |

초기 계약 보완: 작품 PATCH/DELETE 누락, 명시적 null 거부, wall/floor 필드 분리/추가 필드 거부,
문 크기·초대 1~7일·ID 길이·숫자 타입·목적별 MIME/8MiB 이미지·15MiB GLB,
공통 ApiError 직렬화·보안 dependency, preview 전체 데이터/공간 검사 등을 수정했다.
공통 계약 자체를 고친 것이 아니라 실제 구현과 생성 문서를 계약에 맞췄다.
sim은 초기 SeedSequence/가상 혼잡 집계를 `default_rng(seed+r)`/실제 tick 점유로 보완했다.

WS TTL=20초, 클라이언트 갱신=8초. preview는 DB 저장이 아니며 최종 저장은 REST PUT.
A의 마지막 수정은 125ms trailing/coalesced preview 전송 및 release/reset 시 타이머 취소다.
**빠른 변경의 마지막 preview를 버리던 과거 코드로 되돌리지 않는다.**

## 6. 테스트 증거 — 반복하지 말고 우선 재사용

| 실행 단계 | 실제 결과 / 구분 |
| --- | --- |
| Day 8 최종 전체 backend (`e3a12cb`) | **134 passed, 2 xfailed, 5 warnings**. 정상 HTTP 응답 47/47 operation 실행 |
| 같은 기준 frontend | npm ci/typecheck/build 성공, unit **14 passed** |
| 같은 기준 Mac Chrome | fixture 10 + auth 3 + 실제 2D 2 + 실제 3D 4 + 실제 2D↔2D WS 3 = **22 passed** |
| Day 8 마지막 preview 통합 | A: 교차 1 + WS 회귀 3 통과. B Mac: 신규 교차 1 통과 및 typecheck/build만 실행 |
| B 3D 실제 서버 | 계약 HTTP 48건, WS 38건. ready Asset **메타데이터** seed. 파일/S3/React 시험 아님 |
| B 두 사용자 WS | 흐름 13개, HTTP 81건, 수신 WS 121건. 실제 6회 경합·TTL·권한·재연결·stale409. React/파일/S3 아님 |
| Day 11 도면 분석 | 관련 **10 passed**, 계약/fixture 47 ops/25 types PASS. 최초 저대비 검출 실패 재현 후 수정 |
| Day 12 로컬 | worker 관련 **7 passed**, 계약/fixture PASS. 실제 파일 SQLite/별도 Python 프로세스, S3 실패는 대역 |
| Day 12 EC2 | 실제 계약 HTTP **71건**, PNG 실제 S3 업로드, WS 잠금/배치, 실제 worker/S3·결과 동일·복구 통과 |

마지막 전체 pytest 결과는 Day 8 기록이다. Day 11/12 최신 HEAD에서 전체 테스트를 새로 돌렸다고 주장하지 않는다.
새 테스트 개수를 과거 134개에 단순 합산해 전체 통과 수로 발표하지 않는다.
47 operation 성공은 모든 입력/오류 조합을 완전히 검증했다는 의미가 아니다.

기존 xfail 2건: `finish/revoke`의 필수 `{}` 누락/잘못된 본문 422가 고정 OpenAPI에 선언되지 않은 공백.
서버 거부/ApiError는 검사하되 계약 문서 공백은 ADR로 남겼다. 새 skip/기대값 완화를 하지 않았다.
login 429 정책, 관측/예측 히트맵 시간 단위, 조각을 감상 목표로 삼는 모델 정의도 별도 합의/검토 사항.

## 7. Day 9~10 실제 AWS 배포

### 리소스/경로

- Learner Lab: us-east-1, 4시간 세션. 총 $50/사용 $0.40은 초기 사용자 보고값일 뿐 **현재 잔액 아님**.
- EC2: `maru-server`, `i-0feb6a880d3e8c1e7`, Ubuntu 24.04 amd64, t3.small.
  20GiB gp3, private IP `172.31.16.18`.
- SG `maru-sg / sg-0382da90d9eefb2a2`: SSH22/관리자 현재 IP만 허용한 구성.
  공개 8000/8080/SQLite 금지. SSH timeout이면 기존 My IP/32부터 재확인.
- 기존 LabInstanceProfile/LabRole. 실제 STS 역할 및 S3 SDK read/write 성공 확인, 새 IAM 정책/키 생성 없음.
- private S3 `maru-ialim-assets-20261121`, us-east-1.
  생성 때 ACL disabled/BPA 전체/SSE-S3/versioning off 확인. CORS는 실제 프론트 origin 변경 시 재확인.
- `/opt/maru/backend/.venv`, `/opt/maru/frontend/dist`, `/var/lib/maru/maru.db`, `/var/log/maru`.
- `/etc/maru/maru.env`는 root 0600, 디렉터리 root 0700. 내용/키를 채팅이나 Git에 내보내지 않는다.
  DB URL `sqlite:////var/lib/maru/maru.db`, cookie secure=true, 위 bucket/region, 로그 경로를 사용한다.
- `maru-api.service`: maru 계정, Uvicorn127.0.0.1:8000/**workers=1**.
  nginx127.0.0.1:8080에서 SPA/API/WS를 프록시. HTTPS edge 전제이므로 임의 public HTTP 인증에 쓰지 않는다.
- Day 12 `maru-worker.service` 추가, 같은 환경/DB, flock 단일 실행, enable/start 및 Linux unit verify 통과.

### archive 배포 사실

최초 Git clone은 private repo 인증 요구로 중단했다. PAT 공유/레포 공개 전환은 하지 않았다.
`ff91c95a979f71dd91d9a500cd85b3fa6a72a7ae`의 backend/contracts/fixtures/infra와
Day 8 `bb0f5041` frontend build를 tar/scp로 `/opt/maru`에 배포했다.
당시 tar SHA256 `0c8146bc54d661c51cd44c23007fc127f44f98603475171b164593cec86acf17`.
EC2 `/opt/maru/deployment-manifest.json`에 파일 hash/원본 commit 기록이 있다.
이후 unit/검증 도구 추가는 이 원본 manifest를 브랜치 전체 배포 기록으로 갱신한 것이 아니다.
**EC2에서 git pull, 전체 디렉터리 덮어쓰기, 기존 env/DB 삭제를 하지 않는다.**

### HTTPS와 실제 사용자 확인

CloudFront 콘솔 `cloudfront:ListDistributions`가 identity-based policy 부재로 거절됐다.
CreateDistribution 실패를 시험한 것은 아니며 모든 AWS HTTPS 방식이 불가능하다고 일반화하지 않는다.
사용자가 Cloudflare 임시 터널 대안을 선택해 실제 웹 로그인/전시 생성/PNG 등록/편집을 확인했다.
사용자는 외부 터널 관련 수업 안내를 받지 못했다고 했으며, 학교의 명시적 허가가 있었다고 기록하지 않는다.

cloudflared 2026.11.2. 임시 주소는 재실행마다 변경된다. 최초 429는 재시도 후 연결됐고,
ping_group_range/ICMP warning은 웹 터널 정상 연결과 별개였다.
최근 사용자 URL은 `https://abc-shipments-saver-becoming.trycloudflare.com`이지만 **현재 유효성 보장 없음**.
마지막 새 EC2 접속 시 cloudflared 프로세스가 없었고, 이번 Day 12에는 새 외부 터널을 만들지 않았다.
자동 승인 검토가 제3자 외부 노출 이유로 터널 생성을 거절해, 안전한 loopback 검증으로 진행했다.
우회 노출하거나 IAM/네트워크 정책을 확대하지 않는다.

사용자 보고/스크린샷으로 기존 전시 `AWS 배포 확인`·A안·실제 PNG `AWS 이미지 테스트`,
다른 계정 `MARU 관리자-B`의 초대 참여를 확인했다. 닉네임 ‘관리자’는 실제 owner 역할을 뜻하지 않는다.
EC2 Stop/Start 후 API/nginx active와 DB 연결 및 기존 화면 재등장을 확인했지만,
전체 AT-19 백업 복구나 AT-20 외부 두 기기 최종 증거를 모두 완료한 것은 아니다.

### SSH 재개

마지막 public IP **`54.164.141.162`** (Stop/Start 후 바뀔 수 있음).
Mac key 경로 `/Users/ialim/Desktop/3_2/CloudComputing/MARU/Maru-key.pem` — Downloads가 아니다.
키 내용은 읽지 않고 기존 키로 서명만 한다.
기존 AWS 시스템 로그와 대조한 ED25519 공개 지문:
`SHA256:7gc6Y+oaCQyrrOdNgjRo8+QTV645pGaFtXEFl+p/EKs`.
IP 변경 시 같은 기존 호스트 키를 HostKeyAlias로 검증해 접속했다:

```bash
ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=yes \
  -o HostKeyAlias=ec2-52-201-229-193.compute-1.amazonaws.com \
  -i '/Users/ialim/Desktop/3_2/CloudComputing/MARU/Maru-key.pem' \
  ubuntu@54.164.141.162
```

이는 같은 인스턴스라는 기존 근거에 따른 키 재사용이며 StrictHostKeyChecking을 끄는 방식이 아니다.
호스트 키가 실제로 달라지면 무시하지 말고 콘솔과 다시 대조한다.
사용자가 Lab/EC2를 켜고 현재 IP를 주면 SSH 가능한 배포·검증은 에이전트가 직접 수행할 수 있다.

## 8. Day 11~12 결과

### Day 11 — 로컬 도면 분석

기존 Canny 전처리가 계획 §11.1과 달랐고 옅은 벽을 놓치는 사례를 재현했다.
adaptive Gaussian threshold → 축별 morphology open → close → HoughLinesP로 최소 보완했다.
기존 선 병합/bbox 투영/검토 경고/계약은 유지했다.

공식 fixture의 내부 수평/수직 벽, 저대비/불균일 조명, bbox 원점 이동, 해상도 변경,
빈 이미지/잘못된 영역, 사람이 1개 후보를 보정·승인한 geometry만 저장,
재분석이 승인 geometry를 덮어쓰지 않음을 검사했다. 관련 10 passed.

커밋: `b20380c` 구현, `c2e234f` 검사, `e8afd06` 문서.
**실제 A 보정 UI·S3 도면/EC2 OpenCV 실행은 아직 별도 검증이며 현재 EC2에 이 수정은 없다.**

### Day 12 — worker 준비와 실제 EC2 검증

기존 엔진/worker는 재작성하지 않았다. service/flock 및 파일 SQLite/별도 프로세스 회귀를 추가했다.
로컬 7 passed: 큐 1개 두 세션 경합 승자 1개, child process 결과 저장,
running만 WORKER_INTERRUPTED 처리, S3 부분 실패 시 DB 결과 rollback, 2초 progress commit.
Mac에는 systemd가 없어 초기에는 unit 기동을 완료 처리하지 않았다.

사용자가 Lab/EC2를 켜고 IP를 제공한 뒤 직접 SSH로 남은 검증을 수행했다:

- 실제 unit verify/enable/start, API/nginx/worker active.
- 일관 SQLite 사전 백업 및 기존 domain 행 불변 대조.
- 별도 비공개 테스트 전시, 실제 PNG presigned upload/complete/Artwork,
  실제 WS 잠금·REST A/B 배치, 실제 비교 API → worker → SQLite 완료 → 실제 private S3 JSON 읽기.
- 100명×2안×10회 seed=42, 시안 순서 반대로 다시 요청해 지표/히트맵/경로 JSON 전체 동일.
  왕복(제출~결과 object 읽기) **11.395초 / 11.378초**.
- 기존 공식 fixture 엔진 benchmark **7.208초**, 1회 정상/실패0. 입력이 왕복 검사와 다르므로
  시간 차이를 순수 S3 지연으로 해석하지 않는다. 처리 시간 SLA가 아니다.
- 다른 대기/실행 작업이 없는 상태에서 검증 run을 실제 running 중 stop/start.
  failed:WORKER_INTERRUPTED 및 results409, 이후 새 소규모 run completed 확인.
- flock 중복 시도 exit75. EC2 전원 중지/재기동 시험과 service 재시작 시험은 구분한다.
- 사전 기존 행 모두 동일: 전시2/권한1/시안4/벽9/문2/작품1/asset1/placement1, DB integrity ok.
- **HTTP 71건**을 고정 계약에 검증. 기존 전체 API/전체 브라우저 검사를 다시 돌린 것은 아니다.
- GLB는 공식 benchmark에서 장애물 데이터로 사용했을 뿐 이번 실제 GLB 업로드/렌더링 검사는 아님.

커밋: `c699a74` unit/Runbook, `308cddc` 로컬 회귀, `330e656` 로컬 결과,
`56b44f2` 실제 검증 도구/summary, `8cd17b1` EC2 측정 문서. 모두 정상 push.
재실행 도구 `backend/tools/verify_ec2_simulation.py`는 기존 Probe/계약 검사를 재사용한다.
service stop/start·테스트 전시 추가가 있으므로 사용 환경에서 무심코 재실행하지 않는다.

사전 백업은 EC2 `/var/lib/maru/day12-evidence/pre-worker-20261125T171359Z.db`에만 있다.
테스트 전시/계정/실제 S3 결과는 남겨 두었다. 정리하려면 summary의 전용 ID/prefix를 대조하고,
기존 사용자 데이터를 포함하지 않도록 한다. Git에는 DB/인증값/signed URL이 없다.

## 9. 미해결 문제 — 확정 사실과 가설 구분

### A. 작품 이동 후 새로고침하면 위치가 돌아간다는 사용자 보고

처음에는 저장 성공 메시지도 안 나온다고 했다. 이전 대화에서 B 서버 저장 실패로 확정하지 못했다.
Chrome Network로 실제 PUT/재조회 증거를 확보한 결과:

```text
exhibition 18584a9d-7f43-4ed2-bbb3-f8de4ad2c5e9
layout d3c69604-a68f-43a4-ac43-759c2ab0cec6
artwork 3ea1fa6c-7dc1-45ec-b383-de8a52b138f7
PUT expectedVersion 11 → response placement.version 12, layoutVersion 13
wallId 18584a9d-7f43-4ed2-bbb3-f8de4ad2c5e9-south
offsetM 10.01, centerYM 1.602611762221362, side -1
widthM 1.2, heightM .8, depthM .03, rotationDeg 0
새로고침 후 GET placements: 위 버전/벽/좌표/치수 모두 동일
```

따라서 **이 요청의 서버 데이터는 유지됐다**. 모든 과거 증상의 원인이 확정됐다는 뜻은 아니다.
이전 캔버스는 내부 벽 부근에 작품이 보였지만 재조회 후 남쪽 외곽 벽에 보였다.

코드 후보: `frontend/src/features/editor2d/PlanCanvas.tsx`의 wall onDragMove는
`place(point, p.wallId)`로 기존 벽에 투영한다. Konva는 노드를 자유롭게 드래그해 보일 수 있다.
드래그 표시/벽 참조/투영 좌표의 정합성을 A가 재현해야 한다. onDragEnd 좌표 재적용/다른 벽 이동 UX 등은
**확정 수정안이 아니며 A 담당**이다. B는 이 제품 코드를 바꾸지 않았다.
`coordinates.ts`, `EditorWorkspace.tsx`의 place/commit/sync도 함께 확인한다.
`NumberField`는 이미 `step="any"`다. 긴 소수값 때문에 step 위반이라는 가설은 근거가 없다.
처음 ‘혼자 이리저리 움직임’은 A가 같은 계정으로 편집한 것이라고 사용자가 설명했다.
재현 시 다른 탭/동일 계정/실제 다른 편집자의 preview도 구분한다.

### B. 소유자 양도

사용자가 ‘관리자를 B에게 넘기고 본인 권한 낮추기’를 기대했다.
현재 계약의 member patch는 edit/view만 허용하고 owner는 1명 고정이다.
UI의 자신의 owner 선택은 disabled다. 이름에 ‘관리자’가 있어도 owner가 아니다.
**A 단독 결함으로 처리하지 않는다.** owner transfer API/원자적 권한 변경/양도 UI를 새로 원하면
두 사람의 계약/ADR 합의 후 B+A가 구현해야 한다. 현재 미구현이며 임의 추가하지 않았다.

### C. B WS 종료 예외

실제 EC2 journal에서 다음을 관측했다:

```text
app/ws/hub.py:245 receive_json()
starlette.websockets.WebSocketDisconnected:
WebSocket is not connected. Need to call "accept" first.
```

환경 FastAPI0.162.0/Starlette1.10.0/Uvicorn0.54.0/websockets17.4.
현재 catch는 `(WebSocketDisconnect, ValueError)`이며 `WebSocketDisconnected`는 다른 RuntimeError 계열이다.
최소 재현/예외 정리 영향/회귀가 아직 없다. 드래그 표시와 인과관계도 미확인이다.
필요하면 별도 `fix/b-*`에서 고친다. 모든 RuntimeError를 무조건 삼켜서 로그만 없애지 않는다.

### D. 남은 실제 통합/운영 항목

- A wall drag 수정/회귀 결과 수령, 실제 도면 보정·비교 UI 수용 검증.
- Day 11 OpenCV 변경의 실제 EC2 배포/실제 S3 도면 분석은 별도.
- 최신 외부 HTTPS Secure/HttpOnly/SameSite 증거, 실제 서로 다른 외부 기기 2대의 최종 AT-20.
  BrowserContext 2개 테스트를 물리 기기 2대로 표현하지 않는다.
- 실제 EC2 전원 재기동 후 worker enable/DB/S3 재확인, 실제 운영 백업 복구 수용 범위.
  로컬 backup/restore 및 이번 서비스 재시작만으로 전체 AT-19 완료라 하지 않는다.
- CloudWatch 실제 수집은 미확인. 기존 config만으로 성공 처리하지 않는다.
- 계약 422 공백 2건, login429 정책, 관측/예측 heatmap 단위, 조각 감상 목표 정의는 ADR/모델 합의 사항.
- 시뮬레이션은 모델이며 실제 군중 안전/예측 정확도 인증이 아니다.

## 10. 실행 환경·명령 — 필요한 검사만

Mac Python 재사용 경로:
`/Users/ialim/Desktop/3_2/CloudComputing/MARU/MARU_project/backend/.venv/bin/python`.
**venv 경로가 원본이라고 원본의 dirty backend를 실행하지 않는다.** clean worktree 루트에서:

```bash
PYTHONPATH=backend /Users/ialim/Desktop/3_2/CloudComputing/MARU/MARU_project/backend/.venv/bin/python -m pytest -q backend/tests/test_simulation_worker.py backend/tests/test_api.py::test_compare_api_queue_worker_and_result_polling
PYTHONPATH=backend /Users/ialim/Desktop/3_2/CloudComputing/MARU/MARU_project/backend/.venv/bin/python -m pytest -q backend/tests/test_floorplan.py backend/tests/test_api.py::test_floorplan_analysis_returns_candidates_without_persisting
/Users/ialim/Desktop/3_2/CloudComputing/MARU/MARU_project/backend/.venv/bin/python tools/check_contracts.py
```

위 명령은 재현용이며 인수인계 문서 작성 때문에 다시 돌리지 않았다.
의존성은 `backend/requirements.txt`다. 오래된 문서의 requirements.lock 표기는 사용하지 않는다.
Alembic head `949928de1d74`. 운영 DB가 이미 준비됐으면 초기 생성/마이그레이션을 처음부터 반복하지 않는다.
로컬 DB는 별도 `/private/tmp` 경로와 `MARU_COOKIE_SECURE=false`를 사용하고 운영 DB와 분리한다.

Node는 A가 고정한 **24.22.3 / npm11.19.1**, `frontend/package.json`/lock 기준.
과거 `/private/tmp/maru-stage3-runtime/bin`은 없어졌을 수 있으므로 존재 확인 후 재사용한다.
프론트 변경 때만 `npm ci`, `npm run typecheck`, `npm run build`, 관련 unit/E2E를 실행한다.
Mac Chrome `MARU_BROWSER_CHANNEL=chrome`, `PYTHON`에 위 절대 Python 경로.

- fixture E2E: `npm run test:e2e`.
- auth / 실제 2D: 각각 `test:e2e:auth`, `test:e2e:2d:server`, 4180/4181 포트 공유하므로 동시 실행 금지.
- 실제 3D: `test:e2e:3d:server`, 4190/4191. 실제 PNG/GLB 바이트지만 로컬 S3 대역.
- 실제 WS: `test:e2e:ws:server`, 4210/4211. 최신에는 교차 케이스도 포함될 수 있어 파일을 먼저 확인.
- 신규 교차 1개만: `test:e2e:integration` (기존 config의 grep cross-editor).
- 일부 A checker는 `.team-reference/MARU_v3_team_contract/`를 요구한다.
  원본 ZIP으로 임시 참조 경로만 준비하고 공유 계약/fixture를 수정하지 않는다.

## 11. 다음 에이전트의 시작 절차

1. 현재 최신 worktree/branch/HEAD/원격/미커밋 상태부터 확인한다. 원본 dirty checkout과 혼동하지 않는다.
2. 이 문서와 기준 계약, 이어갈 기능의 최신 결과 문서를 읽는다.
3. 사용자가 다음으로 원하는 범위를 확인하고, 이미 증거가 있는 항목은 재사용한다.
   인수인계 요청만으로 Day 13 이후/A 담당 기능/공유 계약/리소스 삭제를 시작하지 않는다.
4. A 드래그 문제가 다음 작업이면 위 PUT/GET 동일 증거와 코드 후보를 A에게 전달할 문서로 정리한다.
   외부 Slack/email 메시지는 별도 명시적 지시 없이 보내지 않는다.
5. B WS 종료 예외나 실제 배포 후속이면 전용 fix/feature 브랜치와 관련 최소 회귀로 진행한다.
6. AWS가 필요할 때만 사용자에게 Lab/기존 EC2 시작과 새 public IP를 요청한다.
   이후 SSH 가능 작업을 사용자가 매번 타이핑하게 하지 말고 직접 수행한다.
   새 터널/외부 노출은 승인/정책을 확인하고 차단을 우회하지 않는다.
7. 의미 있는 커밋/정상 push 후 정확한 SHA·실제 실행 검사·남은 제한을 짧게 보고한다.

**사용자에게 전달할 사실:** B의 Day 12 실제 서버 검증은 끝났다.
다만 A UI 정합성/외부 최종 수용/운영 후속을 포함한 MARU 전체가 다 완료된 것은 아니다.

## 12. 발표자료용 개발 요약 — 2026-12-20 기준

발표 슬라이드를 만들 때 그대로 옮겨 쓸 수 있게 정리했다. 기준은 `feature/b-day13-integration @ 7c9f600`(운영 EC2 배포본, main PR #2)이다.
숫자는 모두 실제 실행 기록에서 가져왔고, 확인하지 못한 것은 12.9에 따로 적었다.

### 12.1 한 줄 소개
- **MARU**: 전시 기획팀이 웹에서 전시 공간을 만들고, 작품을 2D·3D로 함께 배치하고, 관람객 동선을 시뮬레이션으로 비교한 뒤, 확정한 전시를 3D로 공개하는 서비스.
- 팀 2명: A(프론트엔드 화면·3D), B(백엔드·AWS·시뮬레이션). 두 사람 모두 AI 코딩 도구와 함께 개발했다.

### 12.2 풀려는 문제와 접근
| 문제 | MARU의 방법 |
| --- | --- |
| 배치안을 말과 그림으로만 비교한다 | 같은 공간에 A안·B안을 따로 만들고, 같은 조건의 관람객 시뮬레이션으로 수치 비교 |
| 2D 도면과 3D 모습이 따로 논다 | 배치를 미터 좌표 하나로 저장하고 2D·3D가 같은 데이터를 읽고 쓴다 |
| 여러 명이 동시에 고치면 덮어쓴다 | 작품 단위 잠금과 버전 검사, 실시간 동기화 |
| 누가 최종안을 정했는지 흐려진다 | 편집 멤버가 제안하고 관리자가 승인하는 절차, AI가 근거 보고서 작성 |
| 예측과 실제 관람이 다를 수 있다 | 동의한 관람객의 실제 이동 기록을 모아 예측과 비교 |

### 12.3 사용자 흐름 (시연 순서로 쓸 수 있음)
1. **가입·로그인** → 전시 만들기(가로·세로 미터 입력). 외곽 벽 4개와 출입구, 빈 A안이 함께 생긴다.
2. **공간 구성**: 도면 이미지를 올리면 벽 후보를 자동으로 찾고(OpenCV), 사람이 고쳐서 승인한 벽만 저장한다. 벽·문은 직접 추가·이동도 된다.
3. **작품 등록**: 그림·사진(PNG/JPEG), 3D 조각(GLB), 영상(MP4). 설명과 크기를 적는다.
4. **2D·3D 배치**: 그림은 벽에 붙고 조각은 바닥에 놓인다. 2D에서 옮기면 3D에 그대로 반영된다. 시안별 조명도 조절한다.
5. **협업**: 초대 링크로 편집·보기 권한을 준다. 한 작품은 한 번에 한 명만 잡을 수 있고, 다른 사람 화면에 움직임이 바로 보인다. 전시 채팅으로 의견을 나눈다.
6. **시뮬레이션·분석**: 관람객 100명 × 2개 시안 × 10회 반복. 혼잡 지도(히트맵), 이동 거리·시간, 작품별 방문율을 비교하고, 관람객이 움직이는 모습을 다시 재생해 본다.
7. **최종안 결정**: 채팅을 AI로 요약 → "시안 제안하기"로 시안을 하나 또는 여러 개 올림 → 시안마다 요약 보고서 자동 작성 → 관리자가 비교해 승인·반려.
8. **공개와 관람**: 확정 시안을 공개하면 비회원도 동의 후 1인칭(WASD)으로 걸어 다니며 본다. 작품을 누르면 조명이 비친 확대 화면에서 사진은 확대·축소, 조각은 돌려 볼 수 있다.
9. **결과물 내보내기**: 배치표 CSV/JSON, 서버가 만드는 PDF 보고서.

### 12.4 구조 (아키텍처 슬라이드용)
```
브라우저(React + TypeScript, three.js)
   │  HTTPS / WSS (Cloudflare 임시 터널, 시연 때만 켬)
   ▼
EC2 t3.small (Ubuntu 24.04)
   nginx ──┬─ 화면 파일(React 빌드)
           ├─ FastAPI (REST 62개 API + WebSocket)  ── SQLite(WAL)
           └─ worker(별도 프로세스: 시뮬레이션 → 채팅 요약 → 보고서)
   │                         │
   ▼                         ▼
S3 (비공개 버킷: 작품·도면·결과 파일)     외부 AI 요약(Gemini, 키는 서버에만)
CloudWatch (로그·서버 지표)
```
- **프론트**: React, TypeScript, Vite, react-three-fiber(3D), TanStack Query.
- **백엔드**: Python FastAPI, SQLAlchemy, Alembic(DB 변경 이력 10개), Pydantic.
- **데이터**: 배치는 2D·3D 공용 `Placement` 하나. 파일은 S3에 두고 브라우저는 10분짜리 임시 주소로만 올리고 받는다.

### 12.5 AWS 사용 (클라우드 컴퓨팅 과목 핵심)
| 서비스 | 쓰임 | 강조할 점 |
| --- | --- | --- |
| EC2 | API·worker·nginx를 systemd 서비스로 실행 | 재부팅 후 자동 기동, Stop/Start 뒤 데이터 유지 확인(AT-19) |
| S3 | 작품·도면·포스터·시뮬레이션 결과 | 공개 차단 전체 켬, 서명 없는 주소는 403, 서버 측 암호화 |
| IAM | Learner Lab의 LabRole만 사용 | 키를 새로 만들거나 코드에 넣지 않음 |
| CloudWatch | API·worker 로그와 서버 지표 수집 | 로그에는 허용한 항목만 남김(비밀번호·토큰·본문 없음) |
| 보안 그룹 | SSH는 관리자 IP만, 앱 포트는 외부 비공개 | 외부 접속은 HTTPS 터널로만 |
- 비용: Learner Lab 예산 안에서 **시연·시험할 때만 켜고 끝나면 Stop**. 현재 잔액은 콘솔에서 확인해 적는다.
- 배포 절차(매번 같은 순서): 서버 파일과 커밋의 해시 대조 → DB 백업 → 기존 파일 보관 → 교체 → 재시작 → 확인 → 배포 기록 파일 작성. 문제가 생기면 보관한 파일로 되돌린다.

### 12.6 기술적으로 내세울 점
- **계약 먼저**: API·데이터 타입·WebSocket 규칙을 문서(`contracts/`)로 먼저 정하고, 두 사람이 그 문서에 맞춰 따로 개발했다. 바꿀 때는 결정 기록(ADR)을 쓰고 둘 다 승인했다. **ADR 17건**, API 47개에서 62개로 늘었다.
- **2D·3D 한 좌표**: 퍼센트 좌표나 3D 전용 저장소를 따로 두지 않아 두 화면이 어긋나지 않는다.
- **동시 편집 안전장치**: 작품 잠금(20초 유효, 8초마다 갱신), 저장할 때 버전 확인(낡은 화면의 저장은 409), 끊겼다 다시 붙으면 서버 값을 다시 읽는다.
- **벽 보호**: 어떤 시안에서든 작품이 붙어 있는 벽은 옮기거나 지울 수 없다(409와 함께 어떤 배치를 먼저 빼야 하는지 안내).
- **시뮬레이션**: 0.5m 격자 A* 길찾기, 0.5초 단위로 혼잡·대기·관람 시간을 계산. 같은 시드면 결과가 같고 시안 순서를 바꿔도 같다.
  - 실측: 100명 × 2시안 × 10회 = 로컬 2.8초, **EC2 t3.small 8.3초**(요청부터 결과까지 약 11초).
- **AI 활용과 개인정보**: 채팅 요약·보고서에만 외부 AI를 쓴다. 보내기 전에 이름을 가명으로 바꾸고, 사용자가 안내를 보고 동의했을 때만 보낸다. AI가 실패하면 규칙 기반 요약으로 대신한다. 보고서는 이미 만든 요약만 쓰고 채팅 원문을 다시 보내지 않는다.
- **관람객 보호**: 비회원은 동의해야만 입장하고, 동의를 철회하면 기록이 지워진다. 비공개 전시는 존재 자체를 알려 주지 않는다(404).
- **기본 보안**: Argon2 비밀번호, 세션 쿠키와 CSRF 토큰, 로그인 시도 제한(계정 15분 5회·IP 15분 20회), 파일 종류·크기·내용 검사.

### 12.7 검증 수치 (테스트 슬라이드용)
| 항목 | 결과 |
| --- | --- |
| 백엔드 자동 테스트 | **272 통과**(2건은 알려진 계약 문서 공백으로 예상 실패 표시) |
| 계약 검사 | API 62개·타입 33개 일치 |
| 프론트 단위 테스트 | 54 통과 |
| 브라우저 자동 테스트 | 모의 서버 65, 실제 서버 연동 38(로그인 3·실시간 4·3D 4·2D 3·통합 10·p1 7·p2 7) — 2026-12-20 전체 실행 |
| 수용 테스트 | 계획서의 AT-01~20 기준으로 관리(`docs/AT_STATUS.md`) |
| 운영 서버 | 실제 S3 업로드, worker 실행, 재시작 후 복구, CloudWatch 수집 확인 |
- 2026-12-20에 최종 코드로 전체를 다시 돌려 모두 통과했다(§13.3). 그 뒤 코드가 바뀌면 이 숫자를 그대로 쓰지 않는다.

### 12.8 협업 방식과 겪은 문제
- **역할 분리**: A는 화면·3D, B는 서버·AWS. 서로의 폴더는 건드리지 않고, 필요하면 기록을 남긴 예외로만 수정했다.
- **AI와 개발**: 공통 지침(`AGENTS.md`)과 인수인계 문서로 AI가 바뀌어도 같은 규칙으로 이어서 작업했다.
- **겪은 문제와 해결**(발표에서 한두 개 골라 쓰기 좋음)
  - 작품을 옮긴 뒤 새로고침하면 제자리로 돌아간다는 보고 → 미리보기 전송과 저장 순서를 고쳐 해결.
  - 시뮬레이션의 혼잡 계산이 실제 점유와 달랐다 → 시간 단위 점유 방식으로 다시 구현하고 결과가 재현되는지 검사.
  - AI가 "B안"을 "비안"으로 바꿔 썼다 → 결과에서 원래 이름을 되돌리는 처리 추가.
  - 다른 계정이 쓴 작품 설명이 내 화면에 안 보였다 → 작품 변경을 실시간으로 알리도록 수정.
  - 예전 전시는 A안이 자동 확정돼 제안 선택지에 하나만 떴다 → 새 전시는 확정 없이 시작, 관리자가 확정을 풀 수 있게 함.
  - 전시 삭제 때 DB의 자동 삭제에만 기대면 일부가 남았다 → 서버가 순서대로 직접 지우게 하고 테스트로 확인.

### 12.9 한계와 발표 전에 확인할 것
- **구조의 한계**: 서버 1대, SQLite, API 프로세스 1개. 여러 서버로 늘리는 구성(RDS, 로드밸런서, 자동 확장)은 범위 밖이다. 질문이 나오면 "다음 단계는 RDS와 실시간 메시지 중계"라고 답할 수 있다.
- **주소가 고정이 아니다**: 도메인이 없어 시연 때마다 터널 주소가 바뀐다.
- **제공하지 않는 것**: 전시 소유권 넘기기, 삭제한 전시 복구(영구 삭제), 3D 군중 애니메이션.
- **발표 전에 직접 확인할 것**
  - `docs/AT_STATUS.md`의 16~18번은 2026-12-20에 갱신했다. 두 기기 외부 접속 협업(AT-20)의 최종 확인 여부는 아직 적혀 있지 않으니 확인한 뒤 인용한다.
  - 운영 사이트에서 작품 확대 보기, 포스터 변경, Safari 이동, 전시 삭제, "선택 안 함"을 사용자가 직접 눌러 본 기록은 아직 없다.
  - Learner Lab 잔액과 실제 사용 금액.

### 12.10 슬라이드 구성 제안 (10~12장)
1. 제목·팀 소개 → 2. 문제와 목표(12.2) → 3. 서비스 흐름 한 장(12.3) → 4. 시연 또는 화면 캡처 → 5. 구조도(12.4) → 6. AWS 사용과 보안(12.5)
→ 7. 실시간 협업 원리(12.6) → 8. 시뮬레이션과 실측 수치 → 9. AI 요약·승인 절차 → 10. 테스트·검증(12.7) → 11. 겪은 문제와 배운 점(12.8) → 12. 한계와 다음 단계(12.9)


## 13. 최종 개발 결과 — 2026-12-20

이 절이 개발 종료 시점의 공식 기록이다. 앞의 §1~§11은 날짜별 과정 기록이라 숫자가 옛것일 수 있고, 다르면 이 절이 맞다.

### 13.1 최종 기준
| 항목 | 값 |
| --- | --- |
| 최종 코드 | `feature/b-day13-integration @ 7c9f600` (그 뒤 커밋은 문서만 바뀜) |
| main 반영 | PR #2 `feature/b-day13-integration → main`, 충돌 없음. 사용자·A 확인 후 사람이 병합(이 기록 시점에는 아직 열려 있음) |
| 운영 서버 | EC2에 같은 코드 배포 완료(2026-12-19T16:44Z). 서버 파일·계약·화면 파일을 커밋과 해시로 대조 |
| 계약 | REST API 62개, 도메인 타입 33개, WebSocket 규칙 1개 문서. 결정 기록 ADR-0001~0017 |
| DB | Alembic 최신 `d2e4f6a8b0c1`(변경 이력 10개). 운영 DB에 적용됨 |
| 외부 AI | Gemini(`gemini-3.5-flash-lite`), 키는 EC2 `/etc/maru/maru.env`에만 있음. 요약 호출 성공 로그 확인 |

### 13.2 기능별 최종 상태
계획서 우선순위(P0 핵심, P1 목표, P2 후순위) 기준이다.

| 구분 | 기능 | 상태 |
| --- | --- | --- |
| P0 | 가입·로그인·세션·CSRF, 로그인 시도 제한 | 완료 |
| P0 | 전시 생성, 초대 링크(1회·만료), owner/edit/view 권한 | 완료 |
| P0 | 벽·문 수동 편집, 작품이 붙은 벽 보호(409) | 완료 |
| P0 | 이미지·GLB 업로드(비공개 S3, 종류·크기·내용 검사) | 완료 |
| P0 | A/B 시안 생성·복제·이름 변경·삭제 | 완료 |
| P0 | 2D·3D 작품 배치, 같은 좌표 저장 | 완료 |
| P0 | 실시간 협업(작품 잠금, 미리보기, 재연결, 버전 충돌) | 완료 |
| P0 | EC2·S3 배포, HTTPS 접속, 재시작 후 데이터 유지 | 완료 |
| P1 | 도면 이미지에서 벽 후보 찾기와 수동 보정 | 완료 |
| P1 | 관람객 시뮬레이션(A*, 100명×2시안×10회), 히트맵·지표 비교 | 완료. EC2 t3.small 8.3초 |
| P1 | 비회원 동의 후 1인칭 관람, 위치·열람 기록, 철회 시 삭제 | 완료 |
| P1 | 실제 관람 기록과 시뮬레이션 비교 | 완료 |
| P1 | 배치표 CSV/JSON 내보내기 | 완료 |
| P1 | CloudWatch 로그·지표 수집 | 완료(2026-11-29 수집 확인) |
| P2 | 전시 채팅, 떠 있는 채팅창 | 완료 |
| P2 | 영상 작품(MP4), 시안별 조명 | 완료 |
| P2 | 서버 PDF 보고서 | 완료 |
| P2 | 시뮬레이션 다시 보기(리플레이) | 완료 |
| 추가 | 작품 설명, 전시 포스터 | 완료 |
| 추가 | 최종 시안 승인 요청(제안→승인·반려), AI 요약 보고서 | 완료 |
| 추가 | 채팅 AI 요약, 요약에서 시안 제안, 여러 시안 한 번에 제안 | 완료 |
| 추가 | 작품 확대 보기(사진 확대·축소, 조각 회전), 편집자 미리보기 | 완료 |
| 추가 | 전시 영구 삭제, 새 전시는 확정 없이 시작, 최종 시안 "선택 안 함" | 완료 |
| 미제공 | 전시 소유권 넘기기, 삭제한 전시 복구, 3D 군중 애니메이션 | 만들지 않음 |
| 미제공 | RDS·로드밸런서·자동 확장·CloudFront·Lambda | 범위 밖(서버 1대 구성) |

### 13.3 최종 검사 결과 (2026-12-20, 최종 코드로 전부 다시 실행)
| 검사 | 결과 |
| --- | --- |
| 백엔드 `pytest -q` | **272 passed, 2 xfailed** (xfail 2건은 계약 문서 공백으로 미리 표시해 둔 것) |
| 계약 검사 `tools/check_contracts.py` | PASS — API 62개, 타입 33개, fixture 서명 유효 |
| 프론트 typecheck·build | 성공 |
| 프론트 단위 테스트 | 54 통과 |
| 브라우저 테스트(모의 서버) | 65 통과 |
| 브라우저 테스트(실제 서버 연동) | 38 통과 — 로그인 3, 실시간 협업 4, 3D 4, 2D 3, 통합 10, p1 7, p2 7 |
| 실패·건너뜀 | 없음 |
- 실행 환경: 맥북, Chrome, 로컬 FastAPI + SQLite + 실제 worker. S3는 로컬 대역이다.
- 운영 EC2에서의 확인은 아래 13.4와 `docs/test-results/` 아래 날짜별 기록이 근거다.

### 13.4 운영 서버 최종 상태
- EC2 `maru-server`(t3.small, us-east-1), 서비스 `maru-api`·`maru-worker` 실행 중, 상태 확인 주소 200.
- S3 비공개 버킷, 공개 차단 전체 켬. 마지막 백업 시점 객체 109개.
- 12/19~20 배포 4회 모두 같은 절차로 진행했다. 기록 파일은 `/opt/maru/deployment-manifest-{chat,pick,delete,clear}.json`.
- 배포 직전 DB 백업은 `/var/lib/maru/backups/pre-{chat,delete-…,clear-…}`에, 교체 전 파일은 `/opt/maru/.rollback/`에 있다.
- 운영 서버에서 확인한 것: 서비스 정상 실행, 사이트 응답, 로그인 없는 삭제·확정 변경 요청 거절(401), 재시작 후 오류 로그 없음, AI 요약 3건과 보고서 3건 성공 로그.
- 운영 서버에서 확인하지 않은 것: 전시 삭제와 "선택 안 함"을 실제로 눌러 보는 것(운영 데이터가 바뀌므로 하지 않음).
- 접속 주소는 Cloudflare 임시 터널이라 켤 때마다 바뀐다. 시연이 끝나면 터널을 끄고 EC2 Stop → End Lab.

### 13.5 남은 일
1. PR #2 병합(사용자·A).
2. 사용자가 운영 사이트에서 직접 눌러 볼 것: 작품 확대 보기, 포스터 변경, Safari에서 이동, 전시 삭제(시험용 전시로), "선택 안 함".
3. 두 기기 외부 접속 협업(AT-20)의 최종 확인 여부를 `docs/AT_STATUS.md`에 적기.
4. 발표가 끝나면 터널 종료, EC2 Stop, End Lab.
