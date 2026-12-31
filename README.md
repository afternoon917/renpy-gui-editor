# Ren'Py Studio (`renpy-gui-editor`)

Windows용 **하이브리드 Ren'Py 스크립트 GUI 에디터**입니다. **Tauri v2 (Rust 백엔드) + React/TypeScript + CodeMirror 6**로 제작되었으며, 기본 **Primer CSS (라이트 / 다크)** 테마를 비롯해 **Spectrum (라이트 / 다크)**, **PaperCSS**, **98.css**, **PSone.css** 총 7종 스킨을 설정에서 실시간 전환할 수 있습니다. 초보자를 위한 **학습 가이드(Learning Hub)**와 **Rust 가속 Ren'Py 8.6.2 실행기 연동**, 그리고 Ren'Py 공식 샘플 프로젝트 **`The Question`**을 기본 제공합니다.

## 지원 UI 테마 (총 7종, 즉시 전환·자동 저장)

상단 툴바의 **라이트/다크 빠른 전환** 버튼 또는 **테마 설정** 갤러리에서 선택할 수 있습니다.

1. **Primer CSS (라이트 / 다크)** *(기본 테마 — OS 설정 연동)*: [`@primer/primitives`](https://github.com/primer/css) (MIT)
2. **[Spectrum](https://spectrum.adobe.com/) (라이트 / 다크)** — [Adobe Spectrum Web Components 스타일](https://github.com/adobe/spectrum-web-components) (Apache-2.0)
3. **Paper 노트**: [`papercss`](https://github.com/papercss/papercss) (ISC)
4. **Windows 98**: [`98.css`](https://jdan.github.io/98.css/) (MIT)
5. **PlayStation 1**: [`PSone.css`](https://github.com/micah5/PSone.css) (MIT)

## 주요 기능

1. **무손실 하이브리드 편집기 (GUI 블록 ↔ `.rpy` 코드 실시간 동기화)**
   - `.rpy` 원본 텍스트를 단일 진실 공급원으로 유지하며, Rust 코어(`renpy-editor-core`)가 줄 범위(`start_line..end_line`)를 추적해 수정한 줄만 부분 패치합니다. 주석(`#`), Python 코드(`$`, `init python:`), CRLF 줄바꿈을 보존합니다.
   - CodeMirror 6 기반 테마 연동 라이트/다크 구문 강조 및 캐릭터명/이미지 태그/라벨명 자동완성(`Ctrl+Space`).
   - 시나리오 블록 리스트 **드래그 앤 드롭 순서 재정렬** 및 단독 전환(`with fade` 등)·화자 포함 `menu:` 캡션 완벽 지원.
   - 우측 **속성 인스펙터**에서 대사 화자·표정·전환 효과·위치(`left`/`center`/`right`)·선택지(`menu`)·오디오·점프 대상을 폼으로 수정.
2. **클릭·드래그 기반 유기적 상호작용 워크플로우**
   - **이미지 확대 보기 (Lightbox)**: 좌측 이미지 인스펙터에서 썸네일을 클릭하면 확대(`맞춤 / 50% / 100% / 150%`), 체커보드 투명도 토글, 원본 픽셀 크기, 프로젝트 전체 **사용된 스크립트 위치** 검색/점프, 태그 복사, `scene` / `show(좌·중·우)` 삽입을 한 창에서 수행합니다.
   - **코드 에디터 드래그 앤 드롭 스마트 추천 팝업**: 이미지·오디오·캐릭터를 CodeMirror의 원하는 줄로 드래그하면 대상 줄을 표시하고 상황에 맞는 `.rpy` 삽입 코드 후보를 추천합니다(`1`–`5` 단축키로 즉시 삽입, `Esc` 닫기).
   - **클릭 가능한 16:9 라이브 씬 프리뷰**: 배경 클릭 → `scene` 줄 이동, 캐릭터 클릭 → `show` 줄 이동(`Shift+클릭` 시 Lightbox 확대), BGM 배지 클릭 → `play music` 줄 이동, 대사창 클릭 → 현재 대사 줄 포커스.
3. **씬 & 코드 라인 기반 타임라인 (Scene Timeline)**
   - 16:9 씬 프리뷰 바로 아래에 배치되어 배경 구간 컬러 밴드, 시각 전환 플래그 핀(라벨·배경·캐릭터/표정·퇴장·`with` 전환·선택지·`jump/call`), 하단 대사/오디오 틱을 자동 표시합니다.
   - 플래그 클릭 즉시 이동, 드래그 가능한 빨간 재생헤드 스크러빙, 범위 전환(`파일 전체` / `현재 라벨`), 필터(`전체` / `시각 전환만` / `대사+전환`), 이전/다음 플래그 이동 및 **자동 재생(1.4초 스텝)**을 지원합니다.
4. **프로젝트 & 에셋 브라우저**
   - `game/` 스크립트 트리(번역 `tl/` 폴더 접기/펼치기 지원) + 파일별 `label` 아웃라인.
   - 이미지 필터(`게임` / `GUI` / `전체`), 검색, Lightbox 확대, 원클릭 삽입 및 드래그 지원.
   - 오디오 내장 미리듣기 재생, 원클릭/드래그 BGM·효과음 삽입 및 캐릭터 대사 횟수 통계/추가 폼.
5. **전체 분기 플로우차트 (`@xyflow/react` + `dagre`)**
   - 테마 연동 라이트/다크 캔버스 및 MiniMap, 본편 `.rpy`의 `label` 노드와 `jump`(실선), `call`(점선), `menu` 선택지 분기 자동 배치.
   - 정의되지 않은 라벨로 향하는 깨진 점프 및 고립 라벨 경고 배너.
6. **초보자용 학습 가이드 (Learning Hub)**
   - **Ren'Py 구조 이해**: 공식 `the_question` 기준 인터랙티브 `game/` 폴더 트리 설명 + 자동 이미지 태그 변환 체험기.
   - **핵심 문법 6단계 실습**: 캐릭터·배경/스탠딩·대사 태그·오디오·분기·변수/조건문 카드 + 실제 `the_question/game/script.rpy` 줄로 이동하는 **"샘플에서 보기"** / **"에디터에 예시 삽입"**.
   - **에디터 사용법 & 단축키**: 진행률이 저장되는 7단계 따라하기 체크리스트 + 단축키/클릭 조작 + Rust 가속 엔진 연동 가이드.
7. **Rust 가속 Ren'Py 8.6.2 실행 연동**
   - 상단 **엔진 설정**에서 [`afternoon917/renpy-rust-loader`](https://github.com/afternoon917/renpy-rust-loader) 폴더 경로(또는 일반 Ren'Py SDK 폴더 / `renpy.exe`)를 지정하면 원클릭 실행·`lint` 검사·중지가 가능합니다.
   - Windows `\\?\` verbatim 경로 접두사 자동 제거 및 SDK 폴더 지정 시 `renpy.exe` 자동 탐색을 지원합니다.
   - 툴바의 **Rust 가속 / 순정 모드** 토글로 `RENPY_RUST_DISABLE` 환경 변수를 즉시 전환해 비교할 수 있습니다.

## Windows 설치 및 실행

1. GitHub Actions **Windows Build & Release Artifact** 최신 통과 실행에서 `renpy-gui-editor-win64` ZIP 아티팩트를 다운로드해 압축을 풉니다.
2. NSIS 설치 파일(`*-setup.exe`), MSI(`*.msi`), 또는 포터블 `renpy-gui-editor.exe` 중 원하는 방식으로 실행합니다.
3. 앱을 열면 Ren'Py 공식 기본 예제 프로젝트(**The Question**, 한국어 번역 `tl/korean/` 포함)가 자동으로 로드됩니다.
4. 실제 게임 창으로 테스트하려면 우측 상단 **엔진 설정**에서 `renpy-rust-loader` 폴더(또는 Ren'Py SDK 폴더 / `renpy.exe`) 경로를 지정한 뒤 **실행**을 누르세요.

## Android 태블릿 APK

> **주의:** 앱을 제거하면 앱 안에 보관된 프로젝트가 **모두 삭제**됩니다. 제거하거나 다시 설치하기 전에 반드시 ZIP으로 백업하세요.

- 아티팩트 이름이 `renpy-gui-editor-android-arm64-sideload-test-key`이면 빌드마다 바뀌는 임시 키로 서명한 테스트용입니다. 서명이 달라 기존 앱 위에 업데이트로 설치할 수 없습니다.
- 업데이트 설치가 되는 APK(`renpy-gui-editor-android-arm64`)를 만들려면 아래처럼 고정 서명 키를 등록합니다.

### Android APK 서명 설정

1. 키를 한 번만 만들고 안전한 곳에 따로 보관합니다. 키를 잃어버리면 더 이상 업데이트를 배포할 수 없습니다.

   ```bash
   keytool -genkeypair -v -keystore release.jks -storetype PKCS12 -keyalg RSA -keysize 2048 -validity 10000 -alias renpy_studio
   base64 -w0 release.jks    # macOS: base64 -i release.jks
   ```

2. GitHub 저장소의 **Settings → Secrets and variables → Actions**에 시크릿 4개를 등록합니다.

   | 시크릿 | 값 |
   | --- | --- |
   | `ANDROID_KEYSTORE_BASE64` | 위 `base64` 명령의 출력 |
   | `ANDROID_KEYSTORE_PASSWORD` | 키 저장소 비밀번호 |
   | `ANDROID_KEY_ALIAS` | 키 별칭 (예: `renpy_studio`) |
   | `ANDROID_KEY_PASSWORD` | 키 비밀번호 (PKCS12는 키 저장소 비밀번호와 같음) |

키 파일(`*.jks`, `*.keystore`)은 저장소에 커밋하지 마세요. 임시 키 APK에서 고정 키 APK로 처음 옮길 때는 한 번 제거 후 설치해야 하므로 먼저 프로젝트를 백업하세요.

## 로컬 개발 명령

```bash
pnpm install
cargo test --workspace
cargo check --workspace
pnpm exec tsc --noEmit
pnpm test
pnpm build
pnpm tauri dev    # 데스크톱 개발 모드
```

## 오픈소스 출처

- UI 테마: [`@primer/primitives`](https://github.com/primer/css) (MIT), [`@spectrum-web-components/styles`](https://github.com/adobe/spectrum-web-components) (Apache-2.0), [`98.css`](https://jdan.github.io/98.css/) (MIT), [`PSone.css`](https://github.com/micah5/PSone.css) (MIT), [`papercss`](https://github.com/papercss/papercss) (ISC)
- 아이콘: [Google Material Symbols](https://fonts.google.com/icons) (Apache-2.0, Primer · Spectrum 테마), [FAMFAMFAM Silk Icons](https://github.com/legacy-icons/famfamfam-silk) (CC BY 2.5, Mark James, 레트로 테마)
- 기본 샘플 프로젝트: Ren'Py 8.6.2 공식 예제 **`The Question`**
