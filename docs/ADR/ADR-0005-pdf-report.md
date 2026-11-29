# ADR-0005: 설치안 PDF 보고서 (P2)

- 날짜: 2026-11-29
- 제안자/팀원 승인(A/B): B 제안·구현. A가 P2 요청서(`frontend/docs/P2_B_CONTRACT_REQUEST.md`)에서 서버 PDF 통합을 요청, 사용자(B)가 2026-11-29 회의에서 범위 결정.
- 상태: Accepted
- 배경: 계획서 §1.2 P2 "PDF 자동 보고서". 기존 M14 출력은 CSV/JSON뿐이라 설치 담당자·발표용으로 바로 볼 문서가 없다.
- 결정안:
  - `GET /api/layouts/{id}/report.pdf` (회원 세션, 기존 export와 같은 view 권한), 선택 쿼리 `runId`.
  - 내용: 전시·시안 이름/버전/생성 시각, 미터 축척 평면도(벽·문·작품 번호), 배치 표(CSV와 같은 좌표 값),
    `runId`가 있으면 그 시뮬레이션의 이 시안 결과(엔진 버전, 입력값, 주요 지표, 작품별 방문율·감상시간, 평면도 위 히트맵) + 모델 한계 문구.
  - `runId`가 다른 전시거나 이 시안 결과가 없으면 404, 미완료면 409 `RESULTS_NOT_READY`. finalLayout 불변.
  - 한글: reportlab 내장 Adobe 한국어 CID 폰트 `HYSMyeongJo-Medium`(뷰어 제공, 서버 폰트 설치·임베딩 불필요).
- 의존성 추가: `reportlab==4.2.5`, `pillow==13.0.0`(reportlab 필수 의존), `chardet==7.7.0` — `backend/requirements.txt`에 고정.
  EC2 배포 시 venv에 `pip install -r requirements.txt` 필요(이 ADR 승인 후).
  reportlab 4.2.5는 Python 3.12에서 `ast.NameConstant` DeprecationWarning 1건을 낸다(동작 영향 없음). Python 3.14로 올릴 때 reportlab도 올린다.
- 제외한 대안: 브라우저 인쇄(A 화면·레이아웃 의존), 수작업 PDF 작성(한글 처리 취약), matplotlib(더 큼).
- 영향 파일/계약: `contracts/openapi.yaml`(48→49 ops), 생성 타입 재생성, `backend/app/services/report_pdf.py`,
  `backend/app/api/analysis_exports.py`, `backend/requirements.txt`, 테스트. domain schema·DB 불변.
- A 후속: 설치안 출력 화면에 "PDF 보고서" 링크(`<a href=/api/layouts/{id}/report.pdf[?runId=…] download>`) 1개.
- 보안/비용: 기존 인증·권한 재사용, S3·AWS 비용 없음(서버 메모리에서 생성).
- 롤백: 계약·구현 커밋 revert, 생성 타입 재생성, 의존성 줄 제거.
