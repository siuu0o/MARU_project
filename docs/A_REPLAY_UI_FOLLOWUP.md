# A — 재생 통합 후 협업 연결·관람·외곽 벽 검증

기준 브랜치: `feature/b-replay-ui` (`958031c016c524e2b7997d36b0cc161798166c91`). 최초 수신한 코드 커밋은 `15d9763`이며 그 뒤 문서 정정 커밋까지 포함했다.
작업 브랜치: `feature/a-shared-collaboration`.
ADR-0008을 읽고 `features/analysis/replay.ts`, `ReplayComparison.tsx`를 그대로 유지했다.
backend/contracts/fixtures/infra/생성 타입도 기준 브랜치와 동일하다.

## 수정

- 전시 화면에 `ExhibitionCollaboration`을 두어 비공개 전시의 연결을 하나만 연다. 편집기와 ChatPanel은 같은 `CollaborationSession`에 구독한다. 잠금·예상 버전·REST 저장은 기존 CollaborationClient를 유지한다.
- 편집기를 떠날 때 해당 작품 잠금과 UI 구독만 해제한다. 시안·공개 상태 변경 또는 전시 화면 종료 시 페이지가 연결을 닫는다. 재접속 때 등록된 패널의 서버 조회를 마친 후 구독·편집을 허용한다.
- 늦게 마운트된 편집기에도 현재 presence를 전달한다. 원격 사용자 목록을 잃지 않도록 snapshot/join/leave를 갱신하며, 끊김 시 폐기한다. 잠금 토큰은 UI 이벤트에 전달하지 않는다.
- ChatPanel의 별도 소켓 생성·start/stop을 제거했다. seq 중복 제거, REST 이력 커서, 공개 전시의 5초 REST 갱신은 유지한다.
- 관람의 카메라 초기 위치와 입력 리스너를 layout effect에서 준비하고 준비 전 조작 버튼을 비활성화한다. P1/P2 입장 테스트는 lazy 로딩, 캔버스 표시, 조작 가능 상태, 유효 크기의 R3F root/눈높이, 활성 탭을 순서대로 기다린다. 초기 준비만 30초를 허용하며 실제 이동·취소 단언을 낮추지 않았다.
- 키보드 관람 테스트에서 실제 위치는 움직였지만 1초 간격 기록 전에 테스트가 끝나 기록 좌표가 하나뿐인 실패를 Windows에서도 확인했다. 이동 전 위치 기록, 이동 후 다른 좌표 기록을 각각 기다리도록 수정했다. 실제 이동 거리 0.12m 초과, 손님 bearer/동의/종료/철회 검증을 유지한다. 이것이 Mac의 모든 실패 원인이라고 확정하지 않는다.

## 동쪽·남쪽 벽

B 수정 `48263d5`는 시계 방향 외곽 4벽의 `frontSign=+1` 및 기존 외향 배치의 안쪽 side 마이그레이션을 포함한다. A 좌표 수식은 바꾸지 않았다.

실제 API로 전시·작품을 만들고 편집 UI에서 동쪽·남쪽 벽에 저장했다. Konva 마커의 미터 좌표와 R3F textured mesh의 world 위치/정면 벡터를 읽어 검증한다.

- 동쪽: 중심 x가 방 폭보다 작고, 정면은 x 음의 방향.
- 남쪽: 중심 z가 방 깊이보다 작고, 정면은 z 음의 방향.
- 실제 저장된 두 Placement의 side=+1 및 2D/3D 동일 위치 확인. 스크린샷도 로컬 테스트 산출물에 생성한다.
- 기존 배포 DB에도 B의 migration을 적용해야 기존 작품이 수정된다. 신규 전시만 만들어 확인하는 것으로 기존 데이터 보정이 끝났다고 보지 않는다.

## 검증 기록

- `npm ci`: 실행 중인 Vite의 파일 잠금을 피하기 위해 동일 package/lock을 임시 prefix에 복사해 성공(취약점 0).
- `npm run typecheck`, `npm run build`: 성공. 기존 큰 번들 경고 유지.
- `npm test`: 재생 단위 테스트 포함 **34 통과**.
- Chrome 화면 fixture E2E: **22 통과**.
- Windows Chrome/Edge 각각 키보드·터치 각 3회 **6 통과**, 실제 P2 조명·비회원 입장 각 **3회 통과**.
- 실제 WS 서버 전체 `--repeat-each=3`: **12 통과**. 초기 연결의 system.hello/layout.subscribe가 페이지당 1회인지 확인하며, 실제 잠금·409 경합·2D↔3D·오프라인 복구를 각 3회 수행한다.
- 실제 P2 서버: 기존 영상/심사/PDF, 채팅, 조명 및 B 재생 UI **4 통과**. 추가 외곽 벽 테스트는 수정 후 단독 **1 통과**.
- 백엔드 전체(기준 브랜치 소스의 격리 복사본): **215 통과, 2 xfailed, 경고 6**. A 백엔드 변경 없음.

여기의 Chrome/Edge는 Windows다. Mac에서 직접 실행한 결과와 실제 두 기기 검증 결과는 아직 없다. API/SQLite/worker와 루프백 S3 전송 대역을 사용한 로컬 E2E이며 실제 AWS 배포 성공 기록은 아니다.

병렬 브라우저 실행은 `--output`을 각각 다른 폴더로 지정하고 필요하면 `--reporter=list`를 사용한다. 동일 outputDir을 공유한 시도에서 trace 저장 ENOENT가 발생해 결과 폴더를 분리했다.

Mac 재검증 명령(프론트에서, PYTHON은 실제 의존성이 설치된 Python 경로):

```sh
MARU_BROWSER_CHANNEL=chrome npm run test:e2e:ws:server -- --repeat-each=3
MARU_BROWSER_CHANNEL=chrome npm run test:e2e:p1 -- --grep 'anonymous WASD|actual touch' --repeat-each=3
MARU_BROWSER_CHANNEL=chrome npm run test:e2e:p2 -- --grep 'lighting save|real boundary' --repeat-each=3
```

## 다음 배포 후 두 기기 확인

배포된 프론트/백엔드 SHA와 URL, migration 적용 여부를 먼저 기록한다. 기기 1은 owner, 기기 2는 초대받은 edit 계정으로 같은 비공개 전시·같은 시안에 입장한다. 자동화의 두 브라우저 컨텍스트와 실제 두 기기를 구분한다.

1. 각 기기의 전시 WS가 하나이고 layout.subscribe가 한 번인지 확인한다. 채팅 한 건이 상대 화면에 한 번만 표시되는지 확인한다.
2. 한 기기가 작품을 선택하면 다른 기기의 같은 작품 편집이 거절되는지, 미리보기와 저장 결과가 2D↔3D에 한 번씩 전달되는지 확인한다.
3. 한 기기의 네트워크를 끊었다가 복원한다. 초안·잠금이 취소되고 서버 값이 복구되며, 끊긴 동안의 채팅이 누락/중복 없이 나타나는지 확인한다. 409 경합 자동화는 위 명령으로 별도 검증한다.
4. migration이 적용된 기존 전시와 신규 전시의 동쪽·남쪽 작품을 양쪽 화면에서 확인한다.
5. 공개 전환 후 다른 기기의 비로그인 새 탭에서 동의→관람 진입, 키보드/터치 이동·정지, 저장 조명, 종료·철회를 확인한다. 공개 중 편집은 잠겨야 한다.
6. B 재생 화면의 두 시안 동시 재생·탐색·히트맵 표시를 두 기기에서 확인한다.

배포와 실제 기기 실행은 이번 소스 수정으로 자동 수행되지 않는다. 다음 배포 후 실제 URL과 기기별 브라우저 환경을 받아 이 절차의 관측 결과를 함께 기록한다.
