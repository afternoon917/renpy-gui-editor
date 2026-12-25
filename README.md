# Ren'Py Studio (`renpy-gui-editor`)

Windows용 **하이브리드 Ren'Py 스크립트 GUI 에디터**입니다. **Tauri v2 (Rust 백엔드) + React/TypeScript + CodeMirror 6**로 제작되어 가볍고 Windows 한글 IME 입력이 안정적이며, 초보자를 위한 **학습 가이드(Learning Hub)**와 **Rust 가속 Ren'Py 8.6.2 실행기 연동**을 기본 제공합니다.

## 주요 기능

1. **무손실 하이브리드 편집기 (GUI 블록 ↔ `.rpy` 코드 실시간 동기화)**
   - `.rpy` 원본 텍스트를 단일 진실 공급원으로 유지하며, Rust 코어(`renpy-editor-core`)가 줄 범위(`start_line..end_line`)를 추적해 수정한 줄만 부분 패치합니다. 주석(`#`), Python 코드(`$`, `init python:`), CRLF 줄바꿈을 보존합니다.
   - CodeMirror 6 기반 구문 강조 및 캐릭터명/이미지 태그/라벨명 자동완성(`Ctrl+Space`).
   - 우측 **속성 인스펙터**에서 대사 화자·표정·전환 효과·위치(`left`/`center`/`right`)·선택지(`menu`)·오디오·점프 대상을 폼으로 수정.
2. **16:9 라이브 씬 프리뷰**
   - 현재 커서 줄까지 `scene` / `show` / `hide` / `play music` 상태를 누적 계산하여 실제 배경·스탠딩(발화자 하이라이트)·대사창(`{b}`, `{i}`, `{color=...}` 태그 지원)·`menu` 선택지 오버레이를 즉시 렌더링.
3. **프로젝트 & 에셋 브라우저**
   - `game/` 스크립트 트리 + 파일별 `label` 아웃라인.
   - 이미지 썸네일 검색 & 원클릭 `scene` / `show(좌·중·우)` 삽입.
   - 오디오 내장 미리듣기 재생 & 원클릭 BGM/효과음 삽입.
   - 캐릭터(`define ... = Character(...)`) 목록 및 추가 폼.
4. **전체 분기 플로우차트 (`@xyflow/react` + `dagre`)**
   - 프로젝트 전체 `.rpy`의 `label` 노드와 `jump`(실선), `call`(점선), `menu` 선택지 분기 자동 배치.
   - 정의되지 않은 라벨로 향하는 깨진 점프 및 고립 라벨 경고 배너.
5. **초보자용 학습 가이드 (Learning Hub)**
   - **Ren'Py 구조 이해**: 인터랙티브 `game/` 폴더 트리 설명 + 자동 이미지 태그 변환 체험기.
   - **핵심 문법 6단계 실습**: 캐릭터·배경/스탠딩·대사 태그·오디오·분기·변수/조건문 카드 + **"샘플에서 보기"** / **"에디터에 예시 삽입"**.
   - **에디터 사용법 & 단축키**: 진행률이 저장되는 6단계 따라하기 체크리스트 + 단축키 + Rust 가속 엔진 연동 가이드.
6. **Rust 가속 Ren'Py 8.6.2 실행 연동**
   - 상단 **설정**에서 [`afternoon917/renpy-rust-loader`](https://github.com/afternoon917/renpy-rust-loader) 폴더 경로(또는 일반 Ren'Py SDK `renpy.exe`)를 지정하면 원클릭 실행·`lint` 검사·중지가 가능합니다.
   - 툴바의 **Rust 가속 / 순정 모드** 토글로 `RENPY_RUST_DISABLE` 환경 변수를 즉시 전환해 비교할 수 있습니다.

## Windows 설치 및 실행

1. GitHub Actions **Windows Build & Release Artifact** 최신 통과 실행에서 `renpy-gui-editor-win64` ZIP 아티팩트를 다운로드해 압축을 풉니다.
2. NSIS 설치 파일(`*-setup.exe`), MSI(`*.msi`), 또는 포터블 `renpy-gui-editor.exe` 중 원하는 방식으로 실행합니다.
3. 앱을 열면 한국어 샘플 프로젝트(**별빛 방과후 샘플**)가 자동으로 로드됩니다.
4. 실제 게임 창으로 테스트하려면 우측 상단 **설정**에서 `renpy-rust-loader` 폴더(또는 `renpy.exe`) 경로를 지정한 뒤 **▶ 실행**을 누르세요.

## 로컬 개발 명령

```bash
pnpm install
cargo test --workspace
pnpm exec tsc --noEmit
pnpm test
pnpm build
pnpm tauri dev    # 데스크톱 개발 모드
```
