# 화면 제작 동선 점검

| 사용자가 하려는 일 | 기존 문제 | 변경한 경로 |
| --- | --- | --- |
| 대사창 편집 | 프리셋이 가장 먼저 보이고 대사창 설정은 한 단계 더 들어가야 했다. | 화면 제작을 열면 현재 디자인과 대사창 속성이 나온다. |
| 화면에서 요소 선택 | 빠른 메뉴와 알림을 눌러도 선택지 속성이 나왔다. | 요소를 누르면 접힌 속성이 열리고 해당 항목으로 이동한다. |
| 이미지 모서리 조정 | 이미지 목록과 분할선 편집기가 서로 다른 선택 상태를 가졌다. | 이미지 → 화면 요소 → 이미지 분할선 편집에서 같은 파일을 유지한다. 분홍 점선 바깥은 이미지를 늘려도 크기가 유지된다. |
| 디자인 재사용 | 기본 디자인과 예전 디자인이 첫 화면을 차지했다. | 프리셋 → 내 프리셋에서 이름을 붙여 저장한다. 기본 프리셋은 아래에 두고, 예전 파일은 디자인 파일 → 불러오기로 연다. |
| 변경 결과 확인 | 저장과 프로젝트 반영의 차이가 모호했고, 적용 항목은 별도 탭에 있었다. | 프로젝트에 적용을 누르면 바뀔 파일을 고를 수 있다. 복원은 디자인 파일 → 프로젝트 원본 복원에서 실행한다. |

## 저장 범위

- **내 프리셋**은 현재 기기의 앱 또는 브라우저 프로필에 저장된다. CSS와 사용자 이미지를 포함하며 글꼴은 경로만 보관한다. 기기 데이터를 지우기 전에는 JSON으로 내보낸다.
- **기본 프리셋**은 현재 글꼴과 사용자 이미지를 유지한다. 두 종류 모두 현재 해상도를 유지한다. 다른 해상도로 옮긴 뒤에는 픽셀 단위의 여백과 글자 크기를 확인한다.
- **내보내기**는 Ctrl+S로 디자인 JSON을 만든다. **프로젝트에 적용**은 선택한 게임 파일을 바꾼다. **원본 복원**은 최초 적용 전 상태로 돌아간다. 브라우저판 백업은 브라우저 저장소에 남는다.

## 공통 표현

탭과 명령 검색은 시나리오·분기·화면 제작·학습으로 통일한다. 창 제목과 도움말에는 장면 미리보기·속성·코드 편집기를 사용한다. 앱 테마는 편집기 외관, 작업 공간 배치는 창 위치와 배율, 디자인 프리셋은 게임 화면을 가리킨다. CSS와 Ren’Py 파일명은 코드 편집과 적용 범위를 확인할 때 표시한다.

## 참고 기준

- JetBrains [UI Guidelines](https://plugins.jetbrains.com/docs/intellij/ui-guidelines-welcome.html)의 [배치](https://plugins.jetbrains.com/docs/intellij/layout.html), [간결한 문구](https://plugins.jetbrains.com/docs/intellij/writing-short.html), [입력 오류](https://plugins.jetbrains.com/docs/intellij/validation-errors.html) 지침에 따라 관련 옵션을 모으고 적용 실패를 창 안에 표시했다.
- Shneiderman 외, *Designing the User Interface*, 6판 [Eight Golden Rules](https://www.cs.umd.edu/users/ben/goldenrules.html)의 일관성, 결과 피드백, 되돌리기 원칙을 메뉴와 도움말, 불러오기, 원본 복원에 적용했다.
- Nielsen Norman Group의 [Progressive Disclosure](https://www.nngroup.com/articles/progressive-disclosure/)를 참고해 프리셋 관리와 파일 작업은 요청할 때만 펼치도록 했다.
