# MARU WebSocket protocol v3.0 — 동시 편집 단일 계약

> 서버 경로: `/ws/exhibitions/{exhibitionId}`. `wss` for HTTPS, `ws` for local HTTP. Browser session cookie and Origin 검증. **게스트 방문자 토큰은 이 편집 WS에 접속할 수 없다.** 모든 서버 메시지는 authoritative DB commit과의 관계가 명시돼 있다.

## 1. 공통 봉투

```json
{
  "type": "placement.preview",
  "eventId": "evt-f8e8a3d0",
  "exhibitionId": "ex-1",
  "layoutId": "lay-A",
  "payload": {},
  "sentAt": "2026-11-11T12:00:00Z"
}
```

- `eventId`: 클라이언트 송신 시 랜덤 UUID; 재전송 중복을 60초 인메모리 캐시로 제거. 서버→클라는 새 서버 eventId 발급.
- `exhibitionId`: URL과 일치해야 함. `layoutId`: 해당 시안 이벤트에 필수(프레즌스·전시장 geometry 이벤트에는 생략 가능).
- `sentAt`: UTC ISO 8601; **권한·시간·버전 판단에 클라이언트 시각을 사용하지 않음.**
- 이 프로토콜 버전은 `v3.0`; 연결 시 `system.hello`에 protocolVersion 전송. 호환되지 않으면 사용자에게 새로고침 요청 후 닫음.

## 2. 이벤트별 필수 `payload`

| type | 발신 | payload | 동작·반환 |
|---|---|---|---|
| `system.hello` | 서버→클라 | `protocolVersion, serverTime, geometryVersion, userId` | 접속 확인·초기 버전 |
| `presence.snapshot` | 서버→클라 | `members:[{userId,name}]` | 현재 연결 멤버 표시 |
| `presence.join`, `presence.leave` | 서버→전체 | `userId,name?` | 접속/종료 표시; DB 영속 없음 |
| `layout.subscribe` | 클라→서버 | `layoutId` | 해당 시안만 `placement.*` 이벤트 수신; 타 전시/시안 거절 |
| `lock.acquire` | 클라→서버 | `layoutId,artworkId` | DB 트랜잭션으로 편집 lock 경쟁, TTL 20초 |
| `lock.granted` | 서버→요청자 | `layoutId,artworkId,lockToken,expiresAt` | **토큰은 요청자에게만**. 타 사용자에게 보내지 않음 |
| `lock.denied` | 서버→요청자 | `layoutId,artworkId,holderUserId,expiresAt,code` | `LOCK_HELD` 또는 권한/공개 오류 |
| `lock.renew` | 클라→서버 | `layoutId,artworkId,lockToken` | 8초마다 갱신; 실패하면 편집 취소 |
| `lock.renewed` | 서버→요청자 | `layoutId,artworkId,expiresAt` | 연장 완료 |
| `lock.release` | 클라→서버 | `layoutId,artworkId,lockToken` | 소유자 일치 시 해제 |
| `lock.changed` | 서버→해당 시안 | `layoutId,artworkId,locked,holderUserId?,expiresAt?` | 다른 사용자는 객체를 선택하되 수정 금지 |
| `placement.preview` | 클라→서버→해당 시안 | `layoutId,artworkId,placementDraft` | 최대 10Hz, 소유자만 허용, **DB에 쓰지 않음** |
| `placement.committed` | 서버→해당 시안 | `layoutId,artworkId,placement,layoutVersion` | REST PUT/DELETE transaction 성공 **후** 발행 |
| `geometry.committed` | 서버→전시 전체 | `geometryVersion` | 승인된 `PUT geometry` 이후 scene 재조회 지시 |
| `layout.committed` | 서버→전시 전체 | `layoutId,layoutVersion,action` | 시안 생성/복제/삭제/이름 변경(`renamed`, ADR-0003)에 따른 UI 갱신 |
| `chat.message` | 서버→전시 전체 | `message`(ChatMessage) | REST POST 저장 성공 후 발행(ADR-0006). 재연결 시 `GET chat/messages?afterSeq=` |
| `artwork.reviewed` | 서버→전시 전체 | `artworkId,reviewStatus,reviewNote` | 승인·반려 저장 후 발행(ADR-0006) |
| `lighting.committed` | 서버→해당 시안 | `layoutId,version` | 조명 PUT 성공 후 발행; 클라이언트는 GET lighting으로 갱신(ADR-0006) |
| `finalRequest.changed` | 서버→전시 전체 | `request`(FinalLayoutRequest) | 승인 요청 생성·승인·반려·철회·superseded 저장 후 발행(ADR-0010). 승인이면 `GET /api/exhibitions/{id}`로 전시를 다시 읽는다. 보고서 완료는 방송하지 않으므로 목록 `GET`으로 확인. 재연결 시 목록 `GET`을 신뢰 |
| `server.error` | 서버→요청자 | `code,message,refEventId?` | WS 오류(저장되지 않음) |
| `ping`, `pong` | 양방향 | `nonce` | 선택적 생존 확인, 30초 이상 유휴 시 서버 정리 |

## 3. 정확한 배치 저장 순서

```text
CLIENT A                          FASTAPI SERVER                   CLIENT B
layout.subscribe(A) ────────────────►
lock.acquire(A,art-1) ───────────────► DB lock 조건부 upsert
◄──────────────────────────────── lock.granted(token,expiresAt)
                                    ───────────── lock.changed ────► (잠금 표시)
placement.preview (<=10Hz) ────────► lock holder/geometry validate
                                    ───── placement.preview ───────► (그림자 위치만)
PUT /api/layouts/A/placements/art-1
 Headers: X-CSRF-Token, X-Edit-Lock
 JSON: {expectedVersion, placement} ─► 권한/공개/Lock/버전/충돌 검증
                                    ► DB commit (+placement.version)
◄─────────── 200 {placement,layoutVersion}
                                    ───── placement.committed ─────► (확정값·버전 적용)
lock.release ───────────────────────► DB lock delete
                                    ───── lock.changed false ──────►
```

- `expectedVersion=0`은 **아직 배치가 없을 때 새 생성**을 뜻하며, 존재하면 409 `VERSION_CONFLICT`. 기존 배치 수정은 현재 `placement.version` 사용.
- 배치 삭제는 `DELETE ...` JSON body `{expectedVersion}`(또는 구현상 별도 `If-Match` 채택하려면 ADR 필요), 삭제 후 `placement.committed` payload의 `placement:null`과 새 layoutVersion 브로드캐스트.
- `placement.preview`는 최신 드래그의 **시각적 보조**일 뿐 서버에 저장·기록하지 않으며, 새로 접속한 사용자는 이를 DB 상태로 받지 않음.
- 잠금 만료/네트워크 끊김 뒤 PUT은 `423 LOCK_EXPIRED`, 버전 불일치는 `409 VERSION_CONFLICT`, 잘못된 벽 좌표·공간 충돌은 `422 INVALID_PLACEMENT`.
- 편집자가 시안/전시 변경, 다른 계정으로 로그아웃, 관람 페이지로 전환하면 보유 잠금을 release한다. 서버도 disconnect 후 TTL 정리.

## 4. 안전성·재연결·순서

- Server hub는 **한 프로세스**의 WebSocket connection registry. FastAPI Uvicorn workers=1로 고정. 인메모리 presence, DB 저장 `edit_locks`가 lock의 최종 기준.
- 서버는 전송 순서를 보장하는 전용 event sequence를 제공하지 않는다. **최종 `Placement.version`과 `layoutVersion` 비교만 신뢰.** 수신 이벤트가 현재 버전보다 오래되면 무시하고, 버전이 1 이상 건너뛰면 GET `scene` 재조회.
- WS reconnect: 지수 백오프(1s,2s,4s,8s, max 10s), 기존 draft 중단/잠금 토큰 폐기, `GET /api/layouts/{id}/scene`로 전체 동기화하고 subscribe/reacquire. 자동으로 로컬 draft를 덮어써 서버에 저장하지 않는다.
- `session` 철회, owner의 회원 강제 제거, 전시 공개 전환 때 권한 변화를 즉시 검사하여 해당 연결을 close. 전시가 삭제되면(ADR-0016) 그 전시의 연결을 이벤트 없이 close code `4404`로 닫는다; 클라이언트는 재접속하지 않고 REST 404로 삭제를 처리한다. `lockToken`, 세션 쿠키/초대 token을 브로드캐스트하거나 app 로그에 남기지 않는다.
- `Origin` 허용은 현재 접속 HTTPS 도메인과 같아야 한다(도메인 바뀌는 시연 터널에서도 서버에 전달된 `Host/X-Forwarded-Host`를 신뢰 가능한 Nginx에서 정상화; 외부 클라가 직접 forwarded header를 넣지 못하게 프록시에서 덮어씀).

## 5. 메세지 예시

```json
{
  "type":"lock.acquire","eventId":"req-11","exhibitionId":"ex-1",
  "layoutId":"lay-A","payload":{"layoutId":"lay-A","artworkId":"art-1"},
  "sentAt":"2026-11-11T12:00:01Z"
}
```

```json
{
  "type":"placement.preview","eventId":"req-12","exhibitionId":"ex-1",
  "layoutId":"lay-A",
  "payload":{"layoutId":"lay-A","artworkId":"art-1","placementDraft":{
    "mode":"wall","wallId":"wall-north","offsetM":2.2,"centerYM":1.55,
    "side":1,"widthM":1.2,"heightM":0.8,"depthM":0.03,"rotationDeg":0
  }},"sentAt":"2026-11-11T12:00:02Z"
}
```

```json
{
  "type":"placement.committed","eventId":"evt-12","exhibitionId":"ex-1",
  "layoutId":"lay-A","payload":{
    "layoutId":"lay-A","artworkId":"art-1","layoutVersion":7,
    "placement":{"id":"p-1","layoutId":"lay-A","artworkId":"art-1",
    "mode":"wall","wallId":"wall-north","offsetM":2.2,"centerYM":1.55,
    "side":1,"widthM":1.2,"heightM":0.8,"depthM":0.03,"rotationDeg":0,"version":3}
  },"sentAt":"2026-11-11T12:00:03Z"
}
```

## 6. 계약 테스트

- `WS-01`: 한 작품에 simultaneous acquire 2건 → lock.granted 1, lock.denied 1.
- `WS-02`: lock 없는 `PUT` → 423, DB 불변.
- `WS-03`: 20초 TTL 또는 disconnect 후 다른 사용자가 acquire 가능.
- `WS-04`: 다른 시안 구독자는 A 시안 위치 이벤트 미수신.
- `WS-05`: 같은 WS 메시지 반복 eventId → 추가 DB mutation 없음.
- `WS-06`: 저장 후 이벤트 전송 실패하더라도 재접속 GET scene에서 동일한 DB 값 복구.
- `WS-07`: 공개 상태/편집 권한 회수 후 preview/PUT 중단.
