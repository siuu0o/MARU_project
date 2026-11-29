# A · Day15 시연과 재검증

2026-11-29 KST. 전체 기능은 `feature/a-day11-15-completion`을 기준으로 실행한다. 분석/출력과 관람 기능 브랜치를 각각 따로 병합할 필요 없이 이 브랜치에 모두 포함되어 있다. backend와 worker는 B의 실행·배포 설정을 따른다.

## 시연 순서

1. 로그인 → 내 전시 → 새 전시 생성. 도면 없이 시작하거나 벽·문 편집에서 도면 PNG/JPEG/WebP를 분석한다. 후보를 제외·미터 보정한 뒤 선택 후보를 추가하고 공간 저장한다. 분석만으로 geometry가 바뀌지 않는 것을 보여 준다.
2. PNG/GLB 등록 → 2D 배치·저장 → 3D 선택. 카메라 고정 상태에서 작품 이동/회전(Shift+드래그 또는 회전 도구), 배경 클릭으로 카메라 복구, 저장 후 2D와 같은 좌표임을 보여 준다.
3. A 복제 → B의 배치 수정·저장. 시안 이름 변경 시 위치와 버전은 그대로임을 보여 준다. 다른 계정의 잠금 경쟁·미리보기·저장·재연결도 확인한다.
4. 시뮬레이션에서 A/B·100명·10반복·seed42를 선택한다. B worker가 실행 중이어야 한다. 완료 전에는 지표가 없고, 완료 후 공통 색 범위의 히트맵·표본 경로·실제 지표·작품별 방문율/감상 시간이 나타난다.
5. A를 확정·공개한다. 새 비회원 브라우저에서 소개 → 동의 거절(입장/기록 없음) → 다시 안내 → 명시 동의 → WASD 관람. ESC·작품 상세·종료 버튼을 사용한다.
6. owner 결과 분석에서 같은 runId와 확정 시안을 선택한다. 표본 수와 제한, 관측/예측의 칸별 비율 또는 1명당 체류 초를 비교한다. 원시 위치 기록 수와 시뮬레이션 tick 수를 같은 단위로 설명하지 않는다.
7. 설치안 출력에서 **B**를 골라 CSV/JSON 다운로드. 공개 확정 A는 그대로다. 비회원 탭에서 동의를 철회하면 해당 방문 기록·표본이 사라지는 것을 새로고침해 확인한다.

## 로컬 자동 재검증

Node24.22.3/npm11.19.1, B requirements가 설치된 Python venv가 필요하다. Windows의 uvloop/한글 OpenCV 경로 제한은 기존 기록을 따른다. 저장소 backend/계약을 임의 변경하지 않는다.

```powershell
cd frontend
# 다른 worktree의 venv를 사용할 때만 실제 경로를 지정한다.
$env:PYTHON='C:\absolute\path\to\.venv\Scripts\python.exe'
npm ci
npm run typecheck
npm run build
npm test
npm run test:e2e
npm run test:e2e:integration
npm run test:e2e:p1
npm run test:e2e:auth
npm run test:e2e:cross-editor
```

기본은 설치된 Edge다. Mac/Chrome은 `MARU_BROWSER_CHANNEL=chrome`, `PYTHON`에 해당 venv Python 경로를 지정한다. auth/integration/p1은 4180/4181을 공유하므로 순차 실행한다. GPU software renderer 환경에서 브라우저 검사·빌드·benchmark를 병행하지 않는다. p1은 임시 DB와 테스트 S3 전송 대역 및 **변경하지 않은 실제 B worker**를 자동 시작·종료한다. 운영 DB/AWS를 사용하지 않는다.

## 배포와 발표에서 구분할 것

- 프론트는 빌드·로컬 실제 API 수용 검증을 제공했다. 기존 웹 URL에 자동 배포한 것은 아니다. B가 통합·dist 재배포 후 실제 HTTPS/WSS·S3·외부 물리 기기 2대를 확인한다.
- 초기 main JS는 기존 편집기 기반 때문에 여전히 500kB를 넘는다. 관람 화면은 lazy chunk로 나누고, 3D 공유 코드는 관람 동의 후에만 로드한다. 정지/상세 보기 중 연속 렌더링을 중지한다. FPS 목표나 EC2 성능을 로컬 측정으로 주장하지 않는다.
- 본 세션 Windows 백엔드 복구 도구 테스트 2건이 WinError32로 실패한다. 이 문제와 실제 AT-19/20 공동 증거를 해결하기 전 전체 출시 완료·모든 검사 통과로 발표하지 않는다.
- PDF·채팅·승인 워크플로 등 P2는 이 Day11~15 범위에 추가하지 않았다.
