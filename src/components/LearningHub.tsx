import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { computeRovingIndex, isImeComposing } from "../lib/a11y";
import { deriveImageSpec } from "../lib/renpyParser";
import { confirmAction } from "../lib/confirmDialog";
import { isBundledSampleProject } from "../lib/sampleProject";
import { useEditorStore } from "../store/editorStore";
import { SilkIcon, type SilkIconName } from "./SilkIcon";
import { SectionCard } from "./ui/SectionCard";

type LearnTab = "structure" | "syntax" | "guide";

interface FolderEntry {
  id: string;
  path: string;
  isDir: boolean;
  depth: number;
  title: string;
  role: string;
  tip: string;
  example: string;
}

const FOLDER_ENTRIES: FolderEntry[] = [
  {
    id: "game",
    path: "game/",
    isDir: true,
    depth: 0,
    title: "게임 루트 폴더",
    role: "Ren'Py가 실제로 읽는 모든 스크립트(.rpy), 이미지, 오디오, 번역 파일이 들어가는 핵심 폴더입니다.",
    tip: "Ren'Py Studio에서 프로젝트 루트 폴더(예: the_question)를 열면 자동으로 game/ 하위를 스캔합니다.",
    example:
      "the_question/\n  └── game/\n       ├── script.rpy\n       ├── options.rpy\n       ├── screens.rpy\n       ├── gui.rpy\n       ├── illurock.opus\n       ├── images/\n       ├── gui/\n       └── tl/korean/",
  },
  {
    id: "script",
    path: "script.rpy",
    isDir: false,
    depth: 1,
    title: "메인 시나리오 스크립트",
    role: "게임의 시작점인 label start: 이 들어 있는 기본 파일입니다. 스토리가 길어지면 chapter2.rpy처럼 여러 파일로 나눠도 Ren'Py가 전부 하나로 합쳐 읽습니다.",
    tip: "파일 이름은 자유지만 확장자는 반드시 .rpy여야 합니다. .rpyc는 Ren'Py가 자동 생성하는 컴파일 캐시입니다.",
    example:
      "label start:\n    scene bg lecturehall\n    with fade\n    \"It's only when I hear the sounds...\"\n    return",
  },
  {
    id: "options",
    path: "options.rpy",
    isDir: false,
    depth: 1,
    title: "게임 기본 설정",
    role: "게임 제목(config.name), 버전, 저장 폴더 이름, 오디오 사용 여부, 배포 설정을 관리합니다.",
    tip: "초보자는 config.name과 config.save_directory만 먼저 바꿔 주면 충분합니다.",
    example: 'define config.name = _("The Question")\ndefine config.version = "7.0"',
  },
  {
    id: "screens",
    path: "screens.rpy",
    isDir: false,
    depth: 1,
    title: "UI 화면 레이아웃",
    role: "메인 메뉴, 대사창, 선택지 버튼, 세이브/로드 화면의 구조(Screen Language)가 들어 있습니다.",
    tip: "screen 블록 안의 label은 UI 텍스트 위젯이므로 본 에디터의 분기/스토리 라벨 목록에서는 자동으로 제외됩니다.",
    example: 'screen say(who, what):\n    style_prefix "say"\n    window:\n        text what id "what"',
  },
  {
    id: "gui",
    path: "gui.rpy",
    isDir: false,
    depth: 1,
    title: "색상·폰트·크기 테마",
    role: "글자 크기, 강조 색상, 대사창 높이, 기본 폰트 등 디자인 수치를 변수로 모아 둔 파일입니다.",
    tip: "한글 게임에서는 gui.text_font에 한글 지원 폰트(.ttf/.otf)를 지정하는 것이 중요합니다.",
    example: "define gui.accent_color = '#0099cc'\ndefine gui.text_size = 22",
  },
  {
    id: "images",
    path: "images/",
    isDir: true,
    depth: 1,
    title: "자동 이미지 태그 폴더",
    role: "이 폴더에 PNG/WebP/JPG를 넣으면 Ren'Py가 파일명을 소문자로 바꾸고 공백 기준으로 나눠 태그와 속성으로 자동 인식합니다. 하위 폴더 이름은 태그에 들어가지 않고, '_'와 '-'도 공백으로 바뀌지 않습니다.",
    tip: "좌측 이미지 탭에서 썸네일을 클릭하면 확대/사용 위치를 볼 수 있고, 코드 편집기 줄 위로 드래그하면 추천 코드를 바로 삽입합니다.",
    example:
      "images/bg lecturehall.jpg       -> scene bg lecturehall\nimages/sylvie green normal.png  -> show sylvie green normal\nimages/sylvie blue giggle.png   -> show sylvie blue giggle",
  },
  {
    id: "audio",
    path: "illurock.opus / audio/",
    isDir: false,
    depth: 1,
    title: "배경음악 & 효과음",
    role: "the_question 공식 샘플은 game/illurock.opus처럼 바로 game/에 두었으며, 보통 game/audio/ 폴더에 BGM(.opus/.ogg/.mp3/.wav)을 모아 관리합니다.",
    tip: "좌측 오디오 탭에서 바로 미리듣고, 코드 편집기로 드래그하면 play music / play sound / voice 추천 코드를 띄워 줍니다.",
    example:
      'play music "illurock.opus"\nplay sound "audio/sfx_chime.ogg"\nstop music fadeout 1.5',
  },
  {
    id: "tl",
    path: "tl/korean/",
    isDir: true,
    depth: 1,
    title: "다국어 번역 폴더",
    role: "한국어 등 번역 스크립트를 저장하는 폴더입니다. 본 샘플에는 공식 한국어 번역(tl/korean)이 포함되어 있습니다.",
    tip: "좌측 스크립트 탭의 '번역 파일 (tl/)'을 펼쳐 번역 파일을 열 수 있으며, 분기에서는 본편만 깔끔하게 표시됩니다.",
    example: "game/tl/korean/script.rpy\ngame/tl/korean/common.rpy",
  },
];

interface SyntaxLesson {
  id: string;
  step: number;
  title: string;
  desc: string;
  code: string;
  previewBadge: string;
  previewText: string;
  sampleFile: string;
  sampleLine: number;
}

const SYNTAX_LESSONS: SyntaxLesson[] = [
  {
    id: "char",
    step: 1,
    title: "캐릭터 정의 (Character)",
    desc: "매번 이름을 타이핑하는 대신 짧은 변수명(s, m)으로 화자 이름과 색상을 묶어 둡니다. image=를 생략해도 표시 이름(Sylvie)과 같은 태그의 스탠딩을 자동 매칭합니다.",
    code: 'define s = Character(_("Sylvie"), color="#c8ffc8")\ndefine m = Character(_("Me"), color="#c8c8ff")',
    previewBadge: "Sylvie",
    previewText: "변수 s를 쓰면 대사창에 연두색 이름표 'Sylvie'가 표시되고 sylvie 스프라이트가 강조됩니다.",
    sampleFile: "script.rpy",
    sampleLine: 2,
  },
  {
    id: "visual",
    step: 2,
    title: "배경 & 스탠딩 연출 (scene / show / with)",
    desc: "scene은 이전 캐릭터를 지우고 배경을 교체하며, show는 캐릭터를 올립니다. 별도 줄의 with fade / with dissolve 전환 효과도 타임라인에 자동 플래그로 잡힙니다.",
    code: "    scene bg lecturehall\n    with fade\n    show sylvie green normal\n    with dissolve",
    previewBadge: "연출",
    previewText: "강의실 배경이 페이드인되고, Sylvie의 기본 표정이 디졸브로 나타납니다.",
    sampleFile: "script.rpy",
    sampleLine: 15,
  },
  {
    id: "dialogue",
    step: 3,
    title: "대사 & 텍스트 태그",
    desc: "화자 변수 뒤에 따옴표로 대사를 씁니다. {b}굵게{/b}, {i}기울임{/i}, {color=#0066cc}색상{/color} 태그로 강조할 수 있습니다. (일반 대사 예: script.rpy L57)",
    code: '    s "Hi there! How was class?"\n    "{b}Good Ending{/b}."',
    previewBadge: "텍스트",
    previewText: "굵은 글씨 등 Ren'Py 텍스트 태그가 16:9 미리보기 대사창에도 반영됩니다.",
    sampleFile: "script.rpy",
    sampleLine: 233,
  },
  {
    id: "audio",
    step: 4,
    title: "음악(BGM) & 효과음(SFX)",
    desc: "music 채널은 반복 재생되는 배경음악, sound 채널은 단발 효과음입니다. 공식 샘플은 시작 직후 illurock.opus를 재생합니다.",
    code: '    play music "illurock.opus"\n    # 중단할 때:\n    # stop music fadeout 1.5',
    previewBadge: "오디오",
    previewText: "BGM과 효과음은 서로 다른 채널이라 동시에 재생되며, 미리보기의 BGM 배지를 클릭해 줄로 이동할 수 있습니다.",
    sampleFile: "script.rpy",
    sampleLine: 13,
  },
  {
    id: "branch",
    step: 5,
    title: "라벨 & 선택지 분기 (menu / jump)",
    desc: "label은 장면 책갈피이고 menu는 선택지 분기입니다. 질문 문장 앞에 화자(s \"...\")를 붙이는 공식 패턴도 완벽 지원합니다.",
    code: '    menu:\n        "As soon as she catches my eye, I decide..."\n        "To ask her right away.":\n            jump rightaway\n        "To ask her later.":\n            jump later',
    previewBadge: "분기",
    previewText: "상단 '분기' 탭에서 전체 label 연결과 선택지 분기를 한눈에 확인합니다.",
    sampleFile: "script.rpy",
    sampleLine: 40,
  },
  {
    id: "vars",
    step: 6,
    title: "변수 & 조건문 기초 (default / $ / if)",
    desc: "default로 시작값을 선언하고(L7), $로 Python 한 줄을 실행하며(L135), if로 선택 이력에 따라 대사를 바꿉니다(L171).",
    code: "    $ book = True\n    if book:\n        \"Our first game is based on one of Sylvie's ideas...\"",
    previewBadge: "로직",
    previewText: "GUI에서 대사를 수정해도 $와 if Python 코드는 손실 없이 그대로 보존됩니다.",
    sampleFile: "script.rpy",
    sampleLine: 171,
  },
];

interface ChecklistItem {
  id: string;
  title: string;
  detail: string;
  actionLabel: string;
  action: "sidebar_files" | "sidebar_images" | "sidebar_audio" | "editor" | "graph" | "settings";
}

const CHECKLIST_ITEMS: ChecklistItem[] = [
  {
    id: "open_script",
    title: "1. 스크립트 탭에서 공식 the_question 파일·라벨 보기",
    detail: "좌측 스크립트 탭에서 script.rpy 아래의 start / rightaway / marry 등 라벨을 클릭해 원하는 장면으로 이동해 보세요.",
    actionLabel: "스크립트 탭",
    action: "sidebar_files",
  },
  {
    id: "lightbox_image",
    title: "2. 이미지 썸네일을 클릭해 확대 보기",
    detail: "좌측 이미지 탭에서 썸네일을 누르면 원본 픽셀 크기, 투명도 체커보드, 스크립트 내 사용 위치 목록과 즉시 삽입 버튼을 볼 수 있습니다.",
    actionLabel: "이미지 탭",
    action: "sidebar_images",
  },
  {
    id: "drag_drop_asset",
    title: "3. 에셋을 코드 편집기 줄 위로 드래그 앤 드롭",
    detail: "이미지·오디오·캐릭터를 코드 편집기의 원하는 줄에 드래그하면 scene/show/play/대사 추천 팝업이 열립니다. 숫자키 1~5로 즉시 삽입하세요.",
    actionLabel: "편집기로 이동",
    action: "editor",
  },
  {
    id: "timeline_flags",
    title: "4. 씬 타임라인의 플래그 & 자동 재생 탐색",
    detail: "16:9 미리보기 바로 아래 타임라인에서 초록(배경)/파랑(캐릭터)/주황(선택지)/노랑(전환) 깃발을 클릭하거나 재생헤드를 드래그하세요.",
    actionLabel: "편집기로 이동",
    action: "editor",
  },
  {
    id: "preview_audio",
    title: "5. 오디오 탭에서 illurock.opus 미리듣기",
    detail: "오디오 탭의 재생 버튼으로 배경음악을 확인하고, 미리보기 우측 상단 BGM 배지를 눌러 play music 줄로 역추적해 보세요.",
    actionLabel: "오디오 탭",
    action: "sidebar_audio",
  },
  {
    id: "check_graph",
    title: "6. 분기로 스토리 구조 점검",
    detail: "모든 label과 menu 분기를 자동 배치해 보여 줍니다. 노드를 더블클릭하거나 선택 버튼으로 해당 줄로 복귀합니다.",
    actionLabel: "분기",
    action: "graph",
  },
  {
    id: "connect_engine",
    title: "7. Rust 가속 Ren'Py 8.6.2 엔진 연결하기",
    detail: "Windows에서 renpy-rust-loader 폴더 또는 renpy.exe 경로를 설정하면 상단 실행 버튼으로 게임을 바로 테스트할 수 있습니다.",
    actionLabel: "엔진 설정",
    action: "settings",
  },
];

let lastTab: LearnTab = "structure";
const offsets = new Map<LearnTab, number>();

export function LearningHub() {
  const {
    activeFile, cursorLine, completedChecklistIds, projectIndex,
    toggleChecklistItem,
    openFile,
    insertSnippetAndFocus,
    setWorkspace,
    setSidebarTab,
    setSettingsOpen,
  } = useEditorStore();

  const [tab, setTab] = useState<LearnTab>(lastTab);
  const reader = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = reader.current;
    if (!el) return;
    lastTab = tab;
    el.scrollTop = offsets.get(tab) ?? 0;
    return () => { offsets.set(tab, el.scrollTop); };
  }, [tab]);
  const [selectedFolderId, setSelectedFolderId] = useState("script");
  const [samplePath, setSamplePath] = useState("images/sylvie green normal.png");
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const folderRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const selectedFolder = FOLDER_ENTRIES.find((f) => f.id === selectedFolderId) ?? FOLDER_ENTRIES[0];
  const convertedTag = useMemo(() => deriveImageSpec(samplePath), [samplePath]);
  const sampleOpen = useMemo(() => isBundledSampleProject(projectIndex), [projectIndex]);
  const progressPct = Math.round((completedChecklistIds.length / CHECKLIST_ITEMS.length) * 100);

  const runAction = (action: ChecklistItem["action"]) => {
    if (action === "sidebar_files") {
      setWorkspace("editor");
      setSidebarTab("files");
    } else if (action === "sidebar_images") {
      setWorkspace("editor");
      setSidebarTab("images");
    } else if (action === "sidebar_audio") {
      setWorkspace("editor");
      setSidebarTab("audio");
    } else if (action === "editor") {
      setWorkspace("editor");
    } else if (action === "graph") {
      setWorkspace("graph");
    } else if (action === "settings") {
      setSettingsOpen(true);
    }
  };

  const learnTabs: [LearnTab, string, SilkIconName][] = [
    ["structure", "1. Ren'Py 구조 이해", "folder"],
    ["syntax", "2. 핵심 문법 6단계 실습", "page_code"],
    ["guide", "3. 에디터 사용법 · 단축키", "lightbulb"],
  ];

  return (
    <div
      data-pane-region="learn"
      aria-label="초보자 학습 가이드"
      className="flex-1 flex flex-col min-h-0 bg-[var(--ui-canvas-bg)] text-[var(--ui-text)] overflow-hidden"
    >
      {/* Single-row opaque header bar */}
      <div className="shrink-0 bg-[var(--ui-chrome-bg)] border-b border-[var(--ui-border)] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <SilkIcon name="book_open" size={16} />
          <div className="min-w-0">
            <h1 className="text-[12.5px] font-bold leading-tight truncate">학습 가이드</h1>
            <p className="text-[10.5px] ui-muted leading-tight truncate">Ren&apos;Py 구조·문법·에디터 조작 실습</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div role="tablist" aria-label="학습 섹션" className="ui-segmented">
            {learnTabs.map(([id, label, icon], idx) => (
              <button
                key={id}
                ref={(el) => {
                  tabRefs.current[id] = el;
                }}
                id={`learn-tab-${id}`}
                type="button"
                role="tab"
                data-pane-focus={tab === id ? "" : undefined}
                aria-selected={tab === id}
                aria-controls={`learn-panel-${id}`}
                tabIndex={tab === id ? 0 : -1}
                onClick={() => setTab(id)}
                onKeyDown={(e) => {
                  if (isImeComposing(e)) return;
                  const next = computeRovingIndex(idx, learnTabs.length, e.key, { orientation: "horizontal", wrap: true });
                  if (next !== null) {
                    e.preventDefault();
                    const nextId = learnTabs[next][0];
                    setTab(nextId);
                    tabRefs.current[nextId]?.focus();
                  }
                }}
                className={`win98-btn-compact !min-h-[24px] !px-2.5 text-[11px] ${tab === id ? "is-active font-semibold" : ""}`}
              >
                <SilkIcon name={icon} size={14} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <span className="ui-status-pill is-info tabular-nums" title="따라하기 체크리스트 진도 · The Question">
            진도 {progressPct}%
          </span>
        </div>
      </div>

      <div
        ref={reader}
        id={`learn-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`learn-tab-${tab}`}
        className="flex-1 overflow-y-auto bg-[var(--ui-canvas-bg)] p-4"
      >
        <div className="max-w-7xl mx-auto space-y-4">
          {tab === "structure" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Interactive folder tree */}
              <SectionCard
                title="프로젝트 폴더 탐색"
                icon="folder_explore"
                right={<span className="text-[10.5px] ui-muted">클릭 · 방향키</span>}
                className="lg:col-span-5"
                bodyClassName="p-2"
              >
                <div
                  role="listbox"
                  aria-label="Ren'Py 프로젝트 구조"
                  onKeyDown={(e) => {
                    if (isImeComposing(e)) return;
                    const idx = FOLDER_ENTRIES.findIndex((f) => f.id === selectedFolderId);
                    const next = computeRovingIndex(idx, FOLDER_ENTRIES.length, e.key, { orientation: "vertical", wrap: false });
                    if (next !== null) {
                      e.preventDefault();
                      const nextId = FOLDER_ENTRIES[next].id;
                      setSelectedFolderId(nextId);
                      folderRefs.current[nextId]?.focus();
                    }
                  }}
                  className="bg-[var(--ui-inset-bg)] border border-[var(--ui-border)] rounded-[var(--ui-radius-sm)] p-1.5 space-y-0.5"
                >
                  {FOLDER_ENTRIES.map((item) => {
                    const active = item.id === selectedFolderId;
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          folderRefs.current[item.id] = el;
                        }}
                        type="button"
                        role="option"
                        aria-selected={active}
                        tabIndex={active ? 0 : -1}
                        onClick={() => setSelectedFolderId(item.id)}
                        style={{ paddingLeft: `${8 + item.depth * 18}px` }}
                        className={`win98-plain-btn w-full text-left pr-2 py-1.5 text-[11px] flex items-center justify-between gap-2 rounded-sm ui-focus-inset ${
                          active
                            ? "bg-[var(--ui-selection-bg)] text-[var(--ui-selection-text)]"
                            : "text-[var(--ui-text)] ui-row-hover"
                        }`}
                      >
                        <span className="flex items-center gap-1.5 font-mono truncate">
                          <SilkIcon name={item.isDir ? "folder" : "script_code"} size={14} />
                          <span>{item.path}</span>
                        </span>
                        <span className={`text-[10.5px] shrink-0 break-keep ${active ? "opacity-90" : "ui-muted"}`}>
                          {item.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </SectionCard>

              {/* Detail panel + interactive image tag converter */}
              <div className="lg:col-span-7 space-y-4">
                <SectionCard
                  title={`${selectedFolder.path} — ${selectedFolder.title}`}
                  icon={selectedFolder.isDir ? "folder" : "script_code"}
                  bodyClassName="p-3 space-y-2.5 text-[11.5px]"
                >
                  <p className="leading-relaxed text-[var(--ui-text)] break-keep">{selectedFolder.role}</p>

                  <div className="ui-tip p-2.5 flex items-start gap-2 text-[11px]">
                    <SilkIcon name="lightbulb" size={14} className="mt-0.5 shrink-0" />
                    <span className="leading-relaxed break-keep">{selectedFolder.tip}</span>
                  </div>

                  <div className="bg-[var(--ui-code-bg)] border border-[var(--ui-border)] rounded-[var(--ui-radius-sm)] p-2.5">
                    <pre className="text-[11px] font-mono text-[var(--ui-accent)] overflow-x-auto leading-relaxed">
                      {selectedFolder.example}
                    </pre>
                  </div>
                </SectionCard>

                <SectionCard
                  title="자동 이미지 태그 변환 체험기"
                  icon="wand"
                  bodyClassName="p-3 space-y-2.5"
                >
                  <p className="text-[11px] ui-muted break-keep">
                    <code className="ui-code-chip">game/images/</code> 하위 파일 경로를 입력하면 Ren&apos;Py 이미지 태그와 호출 코드를 바로 보여줍니다.
                    폴더는 빼고 파일명만 소문자로 바꿔 공백으로 나누며, <code className="ui-code-chip">_</code>와{" "}
                    <code className="ui-code-chip">-</code>는 이름의 일부로 그대로 남습니다
                  </p>
                  <input
                    type="text"
                    value={samplePath}
                    onChange={(e) => setSamplePath(e.target.value)}
                    className="w-full h-[28px] px-2 font-mono text-[11px]"
                    placeholder="images/bg lecturehall.jpg"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                    <div className="bg-[var(--ui-inset-bg)] border border-[var(--ui-border)] rounded-[var(--ui-radius-sm)] p-2.5">
                      <div className="text-[10.5px] ui-muted mb-1 flex items-center gap-1">
                        <SilkIcon name="picture" size={12} />
                        <span>배경으로 쓸 때</span>
                      </div>
                      <code className="text-[var(--ui-success)] font-mono font-bold">scene {convertedTag.spec}</code>
                    </div>
                    <div className="bg-[var(--ui-inset-bg)] border border-[var(--ui-border)] rounded-[var(--ui-radius-sm)] p-2.5">
                      <div className="text-[10.5px] ui-muted mb-1 flex items-center gap-1">
                        <SilkIcon name="user" size={12} />
                        <span>캐릭터로 띄울 때</span>
                      </div>
                      <code className="text-[var(--ui-accent)] font-mono font-bold">show {convertedTag.spec} at center</code>
                    </div>
                  </div>
                  <div className="text-[11px] ui-muted break-keep">
                    인식된 태그: <code className="font-bold text-[var(--ui-text)]">{convertedTag.tag}</code> · 속성:{" "}
                    <code className="font-bold text-[var(--ui-badge-purple)]">[{convertedTag.attrs.join(", ")}]</code>
                  </div>
                </SectionCard>
              </div>
            </div>
          )}

          {tab === "syntax" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {!sampleOpen && (
                <p id="learn-sample-note" className="ui-tip md:col-span-2 p-2.5 text-[11px] leading-relaxed break-keep">
                  ‘샘플에서 보기’는 공식 예제(The Question)가 열려 있을 때만 쓸 수 있습니다. 프로젝트 보관함의 <b>공식 예제(The Question) 열기</b>로 예제를 먼저 열어 주세요
                </p>
              )}
              {SYNTAX_LESSONS.map((lesson) => (
                <SectionCard
                  key={lesson.id}
                  title={`${lesson.step}. ${lesson.title}`}
                  icon="page_code"
                  right={<span className="ui-status-pill is-neutral">{lesson.previewBadge}</span>}
                  className="flex flex-col h-full"
                  bodyClassName="p-3 flex-1 flex flex-col gap-2.5 text-[11px]"
                >
                  <p className="text-[var(--ui-text)] leading-relaxed break-keep">{lesson.desc}</p>

                  <div className="bg-[var(--ui-code-bg)] border border-[var(--ui-border)] rounded-[var(--ui-radius-sm)] p-2.5">
                    <pre className="text-[11px] font-mono text-[var(--ui-accent)] overflow-x-auto leading-relaxed">
                      {lesson.code}
                    </pre>
                  </div>

                  <div className="ui-tip px-2.5 py-2 text-[11px] flex items-start gap-1.5">
                    <SilkIcon name="accept" size={14} className="mt-0.5 shrink-0" />
                    <span className="break-keep">
                      <b>결과:</b> {lesson.previewText}
                    </span>
                  </div>

                  <div className="mt-auto pt-1 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!sampleOpen}
                      aria-describedby={sampleOpen ? undefined : "learn-sample-note"}
                      title={sampleOpen ? undefined : "공식 예제(The Question)를 열면 사용할 수 있습니다"}
                      onClick={() => void openFile(lesson.sampleFile, lesson.sampleLine)}
                      className="win98-btn-compact flex-1 text-[11px]"
                    >
                      <SilkIcon name="bullet_go" size={14} />
                      <span>
                        샘플에서 보기 ({lesson.sampleFile}:{lesson.sampleLine})
                      </span>
                    </button>
                    <button
                      type="button"
                      className="win98-btn-compact text-[11px]"
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(lesson.code)
                          .then(() => useEditorStore.getState().setStatus("예시 코드를 복사했습니다"))
                          .catch(() => useEditorStore.getState().setStatus("복사할 수 없습니다"))
                      }
                    >
                      코드 복사
                    </button>
                    <button
                      type="button"
                      disabled={!activeFile}
                      onClick={() => {
                        void confirmAction({
                          title: "예시 코드 삽입",
                          message: `${activeFile} L${cursorLine} 아래에 예시를 삽입할까요?`,
                          confirmLabel: "삽입",
                          cancelLabel: "취소",
                        }).then((ok) => {
                          if (ok) void insertSnippetAndFocus(lesson.code);
                        });
                      }}
                      className="win98-btn-compact win98-btn-primary flex-1 text-[11px]"
                    >
                      <SilkIcon name="control_play_blue" size={14} />
                      <span>에디터에 예시 삽입</span>
                    </button>
                  </div>
                </SectionCard>
              ))}
            </div>
          )}

          {tab === "guide" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Interactive checklist */}
              <SectionCard
                title="따라하기 체크리스트"
                icon="tick"
                right={
                  <span className="ui-status-pill is-info tabular-nums">
                    {completedChecklistIds.length} / {CHECKLIST_ITEMS.length} ({progressPct}%)
                  </span>
                }
                className="lg:col-span-7"
                bodyClassName="p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="ui-muted break-keep">완료 상태는 자동으로 저장됩니다</span>
                </div>

                {/* Progress bar */}
                <div className="h-[14px] bg-[var(--ui-inset-bg)] border border-[var(--ui-border)] rounded-[var(--ui-radius-sm)] p-[2px] overflow-hidden">
                  <div
                    className="learn-progress-fill h-full w-full rounded-[2px] bg-[var(--ui-accent)]"
                    style={{ transform: `translateX(${progressPct - 100}%)` }}
                  />
                </div>

                <div className="space-y-2">
                  {CHECKLIST_ITEMS.map((item) => {
                    const done = completedChecklistIds.includes(item.id);
                    return (
                      <div
                        key={item.id}
                        className={`p-2.5 flex items-start gap-2.5 border rounded-[var(--ui-radius-sm)] ${
                          done
                            ? "bg-[var(--ui-canvas-bg)] border-[var(--ui-border)] opacity-75"
                            : "bg-[var(--ui-inset-bg)] border-[var(--ui-border)]"
                        }`}
                      >
                        <div className="mt-0.5 shrink-0 flex items-center">
                          <input
                            id={`chk-${item.id}`}
                            type="checkbox"
                            checked={done}
                            onChange={() => toggleChecklistItem(item.id)}
                          />
                          <label htmlFor={`chk-${item.id}`} className="!mr-0" aria-label={item.title} />
                        </div>
                        <div className="flex-1 min-w-0 cursor-pointer" onClick={() => toggleChecklistItem(item.id)}>
                          <div className={`text-[11.5px] font-semibold break-keep ${done ? "line-through ui-muted" : "text-[var(--ui-text)]"}`}>
                            {item.title}
                          </div>
                          <p className="text-[11px] ui-muted mt-0.5 leading-relaxed break-keep">{item.detail}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => runAction(item.action)}
                          className="win98-btn-compact shrink-0 text-[11px]"
                        >
                          <SilkIcon name="bullet_go" size={14} />
                          <span>{item.actionLabel}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </SectionCard>

              {/* Shortcuts & Rust loader guide */}
              <div className="lg:col-span-5 space-y-4">
                <SectionCard
                  title="단축키 · 클릭 조작"
                  icon="keyboard"
                  bodyClassName="p-2"
                >
                  <div className="bg-[var(--ui-inset-bg)] border border-[var(--ui-border)] rounded-[var(--ui-radius-sm)] px-2 py-1 text-[11px]">
                    <table className="w-full border-collapse">
                      <tbody>
                        {[
                          ["우클릭 (창·빈 곳)", "전용 컨텍스트 메뉴 (웹 기본 우클릭 비활성화)"],
                          ["Ctrl + 휠 / +/-/0", "전체 UI 배율 조절 (75%–150%, 초기화)"],
                          ["창 헤더 드래그", "상·하·좌·우 분할, 중앙 탭 합치기, Shift 맞바꾸기"],
                          ["Ctrl+Shift+M / Esc", "현재 선택 창 최대화 또는 복원"],
                          ["Ctrl+K / Shift+P", "명령 검색 (파일 생성·에셋 추가·프리셋·테마)"],
                          ["Ctrl+P / G", "빠른 파일·라벨 이동 / 줄 번호 이동"],
                          ["F6 / Shift+F6", "에디터 창 영역 순환 이동"],
                          ["←/→ · Shift+←/→ (타임라인)", "이벤트 플래그 이동 / 1줄 미세 이동"],
                          ["↑/↓ · S · V · Space (타임라인)", "시각 전환 이동 / 범위 / 필터 / 자동 재생"],
                          ["←/→ · Enter · Z · B (미리보기)", "장면 넘기기 / 대사 편집 / 확대 / 배경 줄"],
                          ["1~4 · / (탐색기)", "스크립트·이미지·오디오·캐릭터 탭 / 검색"],
                          ["Alt+↑/↓ · Ctrl+D (블록)", "순서 이동 / 복제 (Del 삭제 · Ins 추가)"],
                          ["Ctrl+Enter · Alt+PgUp/PgDn", "속성 즉시 반영 / 이전·다음 블록 편집"],
                          ["Ctrl+F / H / / / M (코드)", "찾기 / 바꾸기 / 주석 / Tab 포커스 모드"],
                          ["↑/↓ · Enter · Ctrl+L (콘솔)", "로그 탐색 / 오류 줄 이동 / 비우기"],
                          ["Ctrl+B / Alt+B / Alt+P / J", "탐색기 / 속성 / 미리보기 / 콘솔 표시 토글"],
                          ["F5 / Shift+F5 / Ctrl+Shift+L", "게임 실행 / 중지 / 문법 검사 Lint"],
                          ["Ctrl+,", "앱 테마 / 작업 공간 배치 / 엔진 설정"],
                        ].map(([key, desc]) => (
                          <tr key={key} className="border-b border-[var(--ui-border)] last:border-0 align-top">
                            <td className="py-1.5 pr-2 whitespace-nowrap">
                              <kbd className="ui-kbd font-mono text-[10px]">
                                {key}
                              </kbd>
                            </td>
                            <td className="py-1.5 text-[var(--ui-text)] leading-snug break-keep">{desc}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </SectionCard>

                <SectionCard
                  title="Rust 가속 Ren'Py 8.6.2 연결"
                  icon="lightning"
                  bodyClassName="p-3 space-y-2.5"
                >
                  <p className="text-[11px] text-[var(--ui-text)] leading-relaxed break-keep">
                    <code className="ui-code-chip">afternoon917/renpy-rust-loader</code>를 <b>엔진 설정</b>에서 지정하면 이미지 바운딩 박스·알파 처리·폴더 스캔을 Rust SIMD로 가속합니다
                  </p>
                  <div className="ui-tip p-2 text-[11px] break-keep">
                    툴바의 <b>Rust 가속 / 순정 모드</b> 전환은 내부적으로 <code className="ui-code-chip">RENPY_RUST_DISABLE</code> 환경 변수를 제어합니다
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="win98-btn-compact win98-btn-primary w-full text-[11px]"
                  >
                    <SilkIcon name="cog" size={14} />
                    <span>테마 / 엔진 설정 열기</span>
                  </button>
                </SectionCard>

                <SectionCard
                  title="오픈소스 디자인 · 샘플 출처"
                  icon="information"
                  bodyClassName="p-3"
                >
                  <ul className="text-[11px] ui-muted space-y-1 list-disc pl-4 leading-relaxed break-keep">
                    <li><b>GitHub Primer CSS (@primer/primitives)</b> (MIT) — 기본 라이트/다크 테마</li>
                    <li><b>@spectrum-web-components/styles</b> (Apache-2.0) — Adobe Spectrum 라이트/다크</li>
                    <li><b>Google Material Symbols</b> (Apache-2.0) — Primer · Spectrum 아이콘</li>
                    <li><b>98.css</b> (MIT) — Windows 98 클래식 테마</li>
                    <li><b>PSone.css</b> (MIT) · <b>papercss</b> (ISC)</li>
                    <li>아이콘 (레트로 테마): <b>FAMFAMFAM Silk Icons</b> (CC BY 2.5, Mark James)</li>
                    <li>기본 샘플: Ren&apos;Py 공식 예제 <b>The Question</b> (Ren&apos;Py 8.6.2)</li>
                  </ul>
                </SectionCard>
              </div>
            </div>
          )}

          {/* Bottom step navigation & credits bar */}
          <div className="bg-[var(--ui-card-bg)] border border-[var(--ui-border)] rounded-[var(--ui-radius)] px-3 py-2 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              className="win98-btn-compact !min-h-[26px] !px-3 text-[11px]"
              disabled={tab === "structure"}
              onClick={() => setTab(tab === "guide" ? "syntax" : "structure")}
            >
              ← 이전 단계
            </button>

            <span className="text-[10.5px] ui-muted flex items-center gap-1.5 min-w-0">
              <SilkIcon name="information" size={12} />
              <span className="truncate">
                Primer · Spectrum · Material Symbols · 98.css · PSone · PaperCSS · The Question
              </span>
            </span>

            <button
              type="button"
              className="win98-btn-compact win98-btn-primary !min-h-[26px] !px-3 text-[11px]"
              disabled={tab === "guide"}
              onClick={() => setTab(tab === "structure" ? "syntax" : "guide")}
            >
              다음 단계 →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
