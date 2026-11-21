# 팀원 B 연동 지점 · 계약 v3.0

> 최신 실제 서버 통합 결과·초대 경로 수정·Day 10 공동 수용 절차는 [TEAM_A_DAY10.md](TEAM_A_DAY10.md)를 확인한다. 아래는 11월 18일 기준의 연동 항목이다.

이 문서는 A의 프론트 구현 상태를 전달하기 위한 로컬 기록이다. 다른 팀원에게 도구로 메시지를 보내거나 공통 계약을 변경하지 않았다.

## 기준 확인

ZIP 그대로의 `.team-reference/MARU_v3_team_contract/contracts/`를 기준으로 생성했다. `frontend/src/lib/api/generated/source-hashes.json`의 세 계약 hash를 B의 기준과 먼저 비교한다. 새 필드/경로/이벤트 추가는 없다. 현재 프론트에서 쓰는 모든 REST body/response는 생성 타입과 브라우저 캡처 계약 검사로 검증한다.

## 연동 순서

1. `GET /api/healthz` → `{status:"ok",version}`. 기존 workspace 서버에서는404였으나, 현재 `feature/a-b-integration`에 B의 v3 소스를 병합했고 서버 pytest134개가 통과했다. 실제 프론트 연동은 B 인수인계의 실행 절차로 새 서버를 기동해 검증해야 한다.
2. 가입·로그인은 선행 CSRF 조회 없이 호출한다. B의 비로그인 `GET /api/auth/csrf`는401이다. 가입 이후 프론트가 별도로 login을 호출하며 `GET /api/auth/me`는 직접 User를 반환한다. REST는 `credentials:include`를 사용한다. **OpenAPI에 필수 `X-CSRF-Token`이 선언된 세션 쓰기 요청**(전시 생성·로그아웃 등)에만 토큰을 조회·첨부한다. 가입·로그인·로그아웃 성공 시 CSRF 캐시를 비워 다음 세션의 토큰을 재사용하지 않는다. 적용 여부는 계약으로 생성한 endpoint 메타데이터를 따른다.
3. 전시 `scope=mine|public` 목록, 전시 상세/생성, members, layouts 조회. 생성 응답은 `{id,ownerId,visibility,layoutId}`이며 Geometry/Scene 응답으로 오인하지 않는다. owner 또는 member edit만 private 편집 UI를 활성화한다. 서버가 최종 검증한다.
4. 빈 시안 POST `{name,empty:true}`, duplicate POST `{name}`, DELETE 204. 공통 Geometry 유지, Artwork catalog 유지, Placement만 시안별 독립. 선택 시안은 프론트 URL `?layout=<id>`에 보관한다.
5. 파일 uploads → **signed URL에 credentials:omit PUT** → complete `{sizeBytes}` → `status:ready` 확인 → Artwork POST. 3D는 `/assets/{assetId}/read-url`을 조회하고 만료 전에 재발급한다. 실제 S3 CORS/만료/signature/외부참조 없는 GLB 검증은 B 필요.
6. `GET /layouts/{id}/scene` 및 `/placements`. 두 화면이 같은 Scene과 PlacementDraft를 사용한다. PUT에는 DB 메타데이터(id/layoutId/artworkId/version)를 placement 안에 중복 전송하지 않는다. `expectedVersion=0` 신규, 수정은 기존 placement.version이다. 삭제 body `{expectedVersion}`, 응답 `{deleted:true,layoutVersion}`.
7. `PUT /exhibitions/{id}/geometry`에 `{expectedVersion,widthM,depthM,walls,doors}`. 외곽 wall ID 유지. `409 WALL_HAS_PLACEMENTS`는 다른 시안을 포함해야 한다. 문 변경도 해당 wall 참조 보호에 포함한다. 프론트는 거절된 form draft를 보존해 배치 제거 후 수정 가능하게 한다.
8. final-layout PUT와 visibility PATCH에 Exhibition.version 사용. public 전시의 편집 요청은 서버 409, 미확정 공개도 거절. 최종 시안/전시 버전과 geometry/layout/placement 버전은 각각 독립이다.
9. 초대 생성 응답 invitePath를 현재 `window.location.origin`과 결합한다. 로그인한 회원이 `/invite/:token`에서 수락한다. 만료·1회 사용·기존 멤버·권한 회수·세션 폐기는 서버 검증 필요.

## WS

- 경로 `/ws/exhibitions/{id}`, page origin에서 ws/wss 자동 선택. Vite는 `/ws` Upgrade를 백엔드에 전달한다. Origin/쿠키 검증과 Nginx 전달은 B 필요.
- `system.hello.protocolVersion="v3.0"` 이후 scene+placements 전체 재조회 완료 → `layout.subscribe` → 편집 허용.
- 전체 봉투: `type,eventId,exhibitionId,layoutId?,payload,sentAt`. 클라이언트 UUID. ping/pong nonce는 15초마다 전송, 중복 eventId는 60초 제거.
- acquire → granted/denied. TTL20s, renew8s, renewed 응답으로 만료 갱신, 만료/거절/연결단절은 초안 취소. lockToken은 UI/로그/공유 presence에 저장하지 않는다.
- preview는 10Hz 이하, 미저장 보조 표시. 실제 저장은 `X-Edit-Lock` + CSRF를 포함한 REST PUT/DELETE뿐이다.
- committed의 layoutVersion이 현재보다 작거나 같으면 무시. 더 최신이면 scene+placements 재조회. 오래 도착한 GET도 cache의 더 높은 geometry/layout 버전을 되돌리지 않는다.
- 연결 단절 시 초안·잠금 토큰 폐기. 1/2/4/8/10초 백오프, 재연결 hello 이후 전량 재조회. 재전송으로 초안을 덮어쓰지 않는다. 1008/4401/4403 종료는 재로그인 안내 후 자동 재연결 중단.
- 레이아웃·전시·권한 변경, 편집 화면 퇴장, 로그아웃 시 연결과 잠금을 정리한다. 공개 전환/권한 회수 시 서버가 즉시 WS를 닫아야 한다.

## 실서버 통합 게이트

fixture 성공은 다음 검증을 대신하지 않는다. `AT-01~12,19~20`은 B 구현과 실제 서비스 환경에서 별도 기록해야 한다.

- A/B 계정 로그인 → edit 초대 → Alice 2D 벽 회화 배치 → Bob 3D에서 위치·높이·회전 변경 → Alice에 반영.
- 동시에 같은 작품 선택 시 정확히 하나만 granted. 잠금 없는 PUT423, stale version PUT409, 다른 시안 이벤트 격리.
- WS 끊기/복구, 새로고침, 서버 재시작 후 scene 일치. 기존 draft 자동 덮어쓰기 없음.
- 모든 시안의 연결 배치 제거 전 wall 변경409. 제거 후 성공, Artwork 원본 유지.
- PNG와 GLB 실제 업로드·complete·presigned GET 만료 갱신, 악성 파일422.
- 외부 서로 다른 실제 기기 2대에서 HTTPS 로그인/쿠키/WSS/S3, DB 백업 복구. AWS 리소스와 비용 변경은 A 작업에서 발생시키지 않았다.

P0 실서버 게이트가 안정된 후 P1 도면 인식 UI → 시뮬레이션 → 동의 기반 관람/관측 → 출력 순으로 진행한다. 현재 해당 화면은 미제공 안내만 표시하며 예측 수치를 만들지 않는다.
