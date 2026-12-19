# ADR-0005 PDF 보고서 샘플 (승인 검토용)

`sample-report.pdf`: 가상 데이터(12×8 m, 내부 벽 1, 회화 2·조각 1, 엔진 1.2.0 결과)로 `build_layout_report`가 만든 3페이지.
1쪽 평면도(벽·내부 벽·출입구·작품 번호, 조각 회전은 2D 편집기와 동일), 2쪽 배치 표, 3쪽 시뮬레이션 지표·작품별 방문율·히트맵.
macOS PDFKit으로 렌더링해 한글(Adobe CID 폰트, 서버 폰트 설치 불필요)·도형 위치를 눈으로 확인했다.
API 테스트: `backend/tests/test_report_pdf.py` (권한 owner/view 200·타인 404·비로그인 401, 미완료 409, 다른 시안 결과 없음 404, 빈 runId 422, finalLayout 불변).
