# A P2 진행 결과 · 관리 동선 수정

2026-11-29 KST. 전체 전달 브랜치 `feature/a-p2-ui`. 최신 B 통합 `2de51e3`을 A `e20e782`에 병합한 기준이다. 기존 사용자 폴더의 미커밋 변경을 보존하고 `.worktrees/a-editor-controls`에서만 작업했다. **P2 전체 완료가 아니다.** 서버/공유 계약이 없는 기능의 구체적인 선행 작업은 [B 계약 요청서](P2_B_CONTRACT_REQUEST.md)에 기록했다.

## 실제 추가한 동작

| 기능 | 구현 및 실제 범위 |
| --- | --- |
| 편집 화면 관리 버튼 | URL·편집기·미저장 초안을 유지하며 현재 전시의 ‘전시 정보’ 바텀시트를 연다. 기본 정보 왼쪽/참여자 권한 오른쪽 기존 구성·권한 검사 재사용 |
| 사이드바 전시 관리 | `/mine` 목록으로 이동하고 시트를 자동으로 열지 않는다. 카드의 전시 관리 버튼으로 개별 시트를 연다. 모바일 아이콘에도 접근성 이름 유지 |
| 모바일 관람 | 터치 방향 버튼·시점 패드, 포인터 capture/cancel·blur·비활성화 시 입력 해제. 기존 XZ 충돌·동의/1초 로그·철회 사용. 입력이 없으면 demand 렌더링 |
| 관람 자세 | WASD/방향키 기본 1.2m/s, Shift 2.4m/s, Ctrl 눈높이 1.1m·속도 절반, Space 낮은 점프와 중력 착지. 시점 높이는 Placement와 분리하며 로그는 기존 XZ만 기록. 점프해도 XZ 벽 충돌을 우회하지 않음 |
| 조명 미리보기 | 편집자 3D의 주변광·주광 강도, 색, 주광 위치와 초기화. 해당 화면의 표시 설정이며 서버 영속 저장/협업 조명 변경은 아님 |
| A/B/C 비교 | 현재 설정으로 A/B·A/C·B/C 실제 작업 세 개를 요청. 요청 전후 공간/배치 버전 검사, 같은 엔진·중복 시안 지표 일치 확인, 세 시안 공통 색 스케일·작품 지표 표시. 단일 3안 서버 run을 새로 만들지 않음 |
| 3D 표본 경로 | 서버가 제공하는 첫 반복 최대 3명 cells를 좌표 그대로 재생/정지/탐색. 선 버퍼는 메모이제이션. 전체 군중이나 도착·체류 타이밍을 재현한다고 표시하지 않음 |
| 인쇄/PDF 저장 | 선택 시안의 fresh scene+summary 버전 일치 확인 후 한글 제목·버전·시각·미터 평면도·배치 표 생성. 브라우저 인쇄에서 PDF로 저장. 미저장 초안/시뮬레이션 결과는 포함하지 않음. B의 Proposed 서버 PDF API는 호출하지 않음 |

기능 보존 브랜치: 관리 동선 `feature/a-editor-management-navigation` (`74cfccc`), 비교·출력 `feature/a-p2-reporting` (`cff446a`). 최종 브랜치는 모두 포함한다.

## 검증

Node24.22.3, Windows, Edge headless/software WebGL. 사용자용 4180/4181을 유지하며 검증 서버는 4280/4281 또는 4290/4291로 분리했다. 테스트 전용 object store는 해당 loopback origin만 허용한다.

| 검사 | 결과 |
| --- | --- |
| `npm ci` | 동일 package.json/lockfile의 격리 설치 **성공, 148 packages/audit 0**. 실행 중인 사용자 서버의 node_modules를 유지. lockfile·의존성 변경 없음 |
| `npm run typecheck`, `npm run build` | **성공**. 최종 build 4.78초, 기존 큰 chunk 경고 유지 |
| `npm test` | **25 passed**. 엔진·지표 불일치 거부, 점프 착지/낮추기 검사 추가 |
| 기존 fixture 브라우저 19개 | 첫 전체 실행 18 passed / 과거 벽 고정 가정 1 failed. 새 벽 간 스냅 동작에 맞춰 목표점을 현재 벽 근처로 수정 후 해당 시나리오 **1 passed**. 픽셀상 부착/PUT/재조회 검증 유지 |
| 분석 fixture | 공통 색 픽셀 비교 + 요청 도중 배치 버전 변경 거부 **2 passed**, 후자는 신규 시나리오 |
| 실제 서버 통합 8개 | 첫 실행 7 passed / 모바일 메뉴 이름 1 failed. 아이콘 접근성 이름을 유지하도록 수정 후 해당 관리 시나리오 **1 passed** |
| P1 기존 실제 서버 4개 | 초기 전체 실행에서 **4 passed**: 동의·철회·비공개 재진입·100×2×10 실제 worker·관측/출력. 자세 추가 후 AT16/17을 아래 재실행 |
| P2 실제 서버 3개 | **3 passed** (1.7분): 관리/인쇄/조명, 실제 모바일 터치, 실제 A/B·A/C·B/C worker. 이후 인쇄 배경 최종 검사 **1 passed**, 선 버퍼 개선 후 A/B/C·경로 재생 **1 passed** |
| 관람 자세·터치 최종 회귀 | `test:e2e:p1 -- --grep 'AT16/17|actual touch'` **2 passed, 25초**. PointerLock 상태에서 실제 Space 점프/착지·Ctrl 눈높이·Shift 이동, 네이티브 CDP touch 이동/회전/cancel·철회 검사 |
| backend `pytest -q` | **178 passed / 2 xfailed / 5 warnings**. 변경하지 않은 B 소스·계약·fixtures·infra를 ASCII 임시 경로에 복사하여 실행. Windows 복구 도구의 종전 2건 실패 해결 확인. xfail은 기존 ADR-0001의 finish/revoke 422 계약 공백 |
| 원래 로컬 미리보기 | 같은 계정으로 로그인, 소유 전시 **2개 보존**, 실제 관리 시트·목록 이동·PDF 버튼 확인. 사용자 DB는 검사 서버와 분리 |

PDF는 처음 파일 헤더만 확인해 놓쳤던 빈 인쇄 화면을 시각 검사에서 발견해 portal로 수정했다. 인쇄 media에서도 내용이 visible이고 backdrop이 투명함을 회귀 조건에 추가했다. 초기 A/B/C 테스트의 label 선택자도 실제 접근성 role로 수정했다. 현재 해결한 오류를 숨기고 첫 전체 실행이 모두 green이었다고 기록하지 않는다.

선택 증거: [실제 B 시안 인쇄 화면](test-results/p2/selected-b-print.png), [실제 생성된 PDF](test-results/p2/selected-b-print.pdf), [세 시안 실제 worker 결과/표본 재생](test-results/p2/three-way-real-worker.png). 원본 trace·토큰·쿠키는 커밋하지 않았다.

## 수정 파일과 확인 방법

- `src/App.tsx`, `pages/ExhibitionPage.tsx`: 편집 상단 관리→시트→닫기 시 초안 유지, 사이드바 전시 관리→목록, 카드 관리→시트.
- `features/visitor/TouchControls.tsx`, `VisitorViewer.tsx`, `movement.ts`: 공개 전시에서 동의 후 터치 조작 켜기, 마우스 시점에서 Shift/Space/Ctrl.
- `features/editor3d/Lighting.tsx`, `Editor3D.tsx`: 편집자 3D의 ‘조명 미리보기’ 펼치기.
- `features/analysis/{ThreeWayComparison,threeWay,PathReplay,ResultMap}`, `pages/SimulationPanel.tsx`: 세 시안 생성 후 시뮬레이션의 ‘A/B/C 세 시안 비교’, 결과 카드의 ‘3D 표본 경로 보기’.
- `pages/PrintReport.tsx`, `ExportPanel.tsx`, `v3.css`: 설치안 출력에서 시안 선택→인쇄/PDF 저장→인쇄 창의 PDF 저장.
- Playwright config/harness: 사용자 서버를 중단하지 않도록 테스트 포트 선택 지원. 기본 명령의 포트는 종전과 같다. 관련 테스트와 문서·선택 증거 추가.

## 미완료와 범위

채팅·작품 승인/반려·소유권 이양·영상·회원 탈퇴/비밀번호 재설정은 현재 API/타입이 없다. 조명 공유 저장·공중 배치·전체 군중 타임라인도 공통 데이터 추가가 필요하다. 서버 PDF ADR-0005는 A 승인 대기이며 `contracts/**`와 B 코드를 임의 병합/변경하지 않았다. [요청서](P2_B_CONTRACT_REQUEST.md)의 합의·B 구현 후 A UI를 이어야 한다.

Lambda/RDS/ALB/Auto Scaling/CloudFront는 B/infra 및 Learner Lab 권한·비용 검토 범위다. 이번 AWS 서비스/비용 변경은 없다. 실제 EC2 배포와 외부 두 기기 AT-20은 미실시이며 Git push가 배포를 의미하지 않는다. 전체 P2/서비스 출시 완료를 주장하지 않는다.
