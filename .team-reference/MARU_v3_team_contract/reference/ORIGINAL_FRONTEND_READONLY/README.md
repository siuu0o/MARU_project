# MARU — React + TypeScript + Vite

기존 MARU 데모의 화면과 스타일을 보존하면서 **React TSX**로 전환한 버전입니다.

## 실행
```bash
npm install
npm run dev
```

## 타입 검사 및 빌드
```bash
npm run typecheck
npm run build
```

프로젝트는 GitHub 저장소의 `frontend/`에 넣어주세요. 현재 MARU 아이보리·브라운 테마와 4열 2:3 전시 포스터 레이아웃을 유지합니다.

## 주요 파일
- `src/App.tsx` / `src/main.tsx` — 타입을 지정한 React 컴포넌트 및 진입점
- `src/templates.ts` — 기존 HTML 화면 템플릿 문자열
- `src/legacy-controller.ts` — 기존 기능(localStorage, 이벤트, 편집, 비교분석)의 임시 호환 로직
- `src/types.ts` — 전시, 참여자 권한, 시안, 작품, 실험 설정의 TypeScript 자료형
- `src/styles.css` — MARU 디자인
- `vite.config.ts` / `tsconfig.json` — Vite·TypeScript 설정

## 주의: TypeScript 전환 범위
JS/JSX 소스 파일은 모두 `.ts`/`.tsx`로 옮겼지만, **기존 컨트롤러는 여전히 DOM을 직접 조작하는 레거시 코드**입니다. 이 파일에는 `// @ts-nocheck`가 적용되어 있으므로 아직 정적 타입 검사 대상이 아닙니다. React 컴포넌트와 신규 타입 모델은 엄격한 TypeScript 검사 대상입니다. 따라서 이것은 기존 데모를 보존한 *1차 변환본*이며, 완전한 타입 안전 React 네이티브 코드로 재작성한 것은 아닙니다.

데모 로그인/권한과 시뮬레이션은 프론트엔드 시연용이며 실제 인증이나 검증된 예측 기능을 제공하지 않습니다.
