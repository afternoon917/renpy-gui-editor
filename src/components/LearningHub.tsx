import { useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Code2,
  Folder,
  FolderOpen,
  Keyboard,
  Lightbulb,
  Play,
  Sparkles,
  Wand2,
  Zap,
} from "lucide-react";
import { deriveImageSpec } from "../lib/renpyParser";
import { useEditorStore } from "../store/editorStore";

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
    tip: "Ren'Py Studio에서 프로젝트 루트 폴더를 열면 자동으로 game/ 하위를 스캔합니다.",
    example: "내게임/\n  └── game/\n       ├── script.rpy\n       ├── options.rpy\n       ├── images/\n       └── audio/",
  },
  {
    id: "script",
    path: "script.rpy",
    isDir: false,
    depth: 1,
    title: "메인 시나리오 스크립트",
    role: "게임의 시작점인 label start: 이 들어 있는 기본 파일입니다. 스토리가 길어지면 chapter2.rpy처럼 여러 파일로 나눠도 Ren'Py가 전부 하나로 합쳐 읽습니다.",
    tip: "파일 이름은 자유지만 확장자는 반드시 .rpy여야 합니다. .rpyc는 Ren'Py가 자동 생성하는 컴파일 캐시입니다.",
    example: "label start:\n    scene bg classroom with fade\n    \"이야기가 시작됩니다.\"\n    return",
  },
  {
    id: "options",
    path: "options.rpy",
    isDir: false,
    depth: 1,
    title: "게임 기본 설정",
    role: "게임 제목(config.name), 버전, 저장 폴더 이름, 오디오 사용 여부, 배포 설정을 관리합니다.",
    tip: "초보자는 config.name과 config.save_directory만 먼저 바꿔 주면 충분합니다.",
    example: "define config.name = _(\"나의 첫 비주얼 노벨\")\ndefine config.version = \"0.1.0\"",
  },
  {
    id: "screens",
    path: "screens.rpy",
    isDir: false,
    depth: 1,
    title: "UI 화면 레이아웃",
    role: "메인 메뉴, 대사창, 선택지 버튼, 세이브/로드 화면의 구조(Screen Language)가 들어 있습니다.",
    tip: "처음에는 건드리지 않아도 기본 UI가 잘 동작합니다. 익숙해진 뒤 디자인 커스터마이징에 활용해 보세요.",
    example: "screen say(who, what):\n    style_prefix \"say\"\n    window:\n        text what id \"what\"",
  },
  {
    id: "gui",
    path: "gui.rpy",
    isDir: false,
    depth: 1,
    title: "색상·폰트·크기 테마",
    role: "글자 크기, 강조 색상, 대사창 높이, 기본 폰트 등 디자인 수치를 변수로 모아 둔 파일입니다.",
    tip: "한글 게임에서는 gui.text_font에 한글 지원 폰트(.ttf/.otf)를 지정하는 것이 중요합니다.",
    example: "define gui.accent_color = '#6366f1'\ndefine gui.text_size = 28",
  },
  {
    id: "images",
    path: "images/",
    isDir: true,
    depth: 1,
    title: "자동 이미지 태그 폴더",
    role: "이 폴더에 PNG/WebP/JPG를 넣으면 Ren'Py가 파일명을 공백 기준 태그로 자동 인식합니다.",
    tip: "images/bg classroom.png → scene bg classroom, images/eileen/happy.png → show eileen happy로 바로 호출됩니다!",
    example: "images/bg classroom.png   -> scene bg classroom\nimages/eileen happy.png   -> show eileen happy\nimages/minsu/smile.png    -> show minsu smile",
  },
  {
    id: "audio",
    path: "audio/",
    isDir: true,
    depth: 1,
    title: "배경음악 & 효과음 폴더",
    role: "BGM(.ogg/.mp3/.wav)과 효과음 파일을 보관합니다. 왼쪽 오디오 탭에서 바로 미리듣고 삽입할 수 있습니다.",
    tip: "실제 배포 시에는 용량이 작고 루프가 깔끔한 .ogg 포맷을 가장 추천합니다.",
    example: "play music \"audio/bgm_morning.wav\" fadein 1.0\nplay sound \"audio/sfx_chime.wav\"\nstop music fadeout 1.5",
  },
  {
    id: "tl",
    path: "tl/",
    isDir: true,
    depth: 1,
    title: "다국어 번역 폴더",
    role: "영어·일본어 등 번역 스크립트를 저장하는 폴더입니다. Ren'Py 런처의 '번역 생성' 기능으로 자동 만들어집니다.",
    tip: "초반 개발 단계에서는 없어도 전혀 문제없습니다.",
    example: "game/tl/english/script.rpy\ngame/tl/japanese/script.rpy",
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
    desc: "매번 이름을 타이핑하는 대신 짧은 변수명(e, m)으로 화자 이름, 색상, 기본 이미지 태그를 묶어 둡니다.",
    code: 'define h = Character("하늘", color="#f9a8d4", image="eileen")',
    previewBadge: "하늘",
    previewText: "변수 h를 쓰면 대사창에 분홍색 이름표 '하늘'이 표시됩니다.",
    sampleFile: "script.rpy",
    sampleLine: 5,
  },
  {
    id: "visual",
    step: 2,
    title: "배경 & 스탠딩 연출 (scene / show)",
    desc: "scene은 이전 캐릭터를 모두 지우고 배경을 교체하며, show는 배경 위에 캐릭터를 올립니다. at으로 위치, with로 전환 효과를 지정합니다.",
    code: "    scene bg classroom with fade\n    show eileen happy at left with dissolve",
    previewBadge: "연출",
    previewText: "교실 배경이 페이드인 되고, 왼쪽에 에일린이 디졸브로 등장합니다.",
    sampleFile: "script.rpy",
    sampleLine: 14,
  },
  {
    id: "dialogue",
    step: 3,
    title: "대사 & 텍스트 태그",
    desc: "화자 변수 뒤에 따옴표로 대사를 씁니다. {b}굵게{/b}, {i}기울임{/i}, {color=#67e8f9}색상{/color} 태그로 강조할 수 있습니다.",
    code: '    e "{b}반가워!{/b} {color=#67e8f9}Ren\'Py{/color}는 정말 직관적이야."',
    previewBadge: "에일린",
    previewText: "굵은 글씨와 하늘색 강조가 라이브 프리뷰에도 그대로 반영됩니다!",
    sampleFile: "script.rpy",
    sampleLine: 23,
  },
  {
    id: "audio",
    step: 4,
    title: "음악(BGM) & 효과음(SFX)",
    desc: "music 채널은 반복 재생되는 배경음악, sound 채널은 한 번만 재생되는 효과음입니다. fadein으로 부드럽게 시작할 수 있습니다.",
    code: '    play music "audio/bgm_morning.wav" fadein 1.0\n    play sound "audio/sfx_chime.wav"',
    previewBadge: "오디오",
    previewText: "BGM과 효과음은 서로 다른 채널이라 동시에 재생됩니다.",
    sampleFile: "script.rpy",
    sampleLine: 15,
  },
  {
    id: "branch",
    step: 5,
    title: "라벨 & 선택지 분기 (menu / jump / call)",
    desc: "label은 장면 책갈피입니다. jump는 완전히 이동하고, call은 return을 만나면 호출한 다음 줄로 돌아옵니다.",
    code: '    menu:\n        "옥상으로 간다":\n            jump rooftop_scene\n        "도움말 듣기":\n            call quick_tip',
    previewBadge: "분기",
    previewText: "상단 '분기 플로우차트' 탭에서 전체 연결 구조를 한눈에 볼 수 있습니다.",
    sampleFile: "script.rpy",
    sampleLine: 32,
  },
  {
    id: "vars",
    step: 6,
    title: "변수 & 조건문 기초 (default / $ / if)",
    desc: "default로 게임 시작 시 기본값을 선언하고, $로 Python 한 줄을 실행하며, if로 호감도 등에 따라 대사를 바꿉니다.",
    code: "    $ affinity += 1\n    if affinity >= 1:\n        e \"오늘 함께 가줘서 고마워!\"\n    else:\n        e \"다음엔 꼭 같이 가자.\"",
    previewBadge: "로직",
    previewText: "GUI에서 대사를 수정해도 $와 if Python 코드는 손실 없이 보존됩니다.",
    sampleFile: "chapter2.rpy",
    sampleLine: 22,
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
    title: "1. 스크립트 탭에서 파일과 라벨 아웃라인 살펴보기",
    detail: "좌측 스크립트 탭에서 .rpy 파일 아래의 # label 목록을 눌러 원하는 장면으로 바로 이동해 보세요.",
    actionLabel: "스크립트 탭 열기",
    action: "sidebar_files",
  },
  {
    id: "edit_dialogue",
    title: "2. 블록을 클릭해 인스펙터에서 대사 고치기",
    detail: "하이브리드 편집에서 대사 카드를 누르고 우측 인스펙터로 수정하면 원본 주석·코드가 유지된 채 해당 줄만 갱신됩니다.",
    actionLabel: "편집기로 이동",
    action: "editor",
  },
  {
    id: "insert_image",
    title: "3. 이미지 탭에서 배경/캐릭터 원클릭 삽입하기",
    detail: "이미지 썸네일 아래의 scene 또는 좌 / 중 / 우 버튼을 눌러 현재 커서 아래에 연출 코드를 넣어 보세요.",
    actionLabel: "이미지 탭 열기",
    action: "sidebar_images",
  },
  {
    id: "preview_audio",
    title: "4. 오디오 탭에서 BGM 미리듣기 & 삽입하기",
    detail: "재생 버튼으로 소리를 바로 확인하고 BGM 삽입 / 효과음 삽입을 눌러 보세요.",
    actionLabel: "오디오 탭 열기",
    action: "sidebar_audio",
  },
  {
    id: "check_graph",
    title: "5. 분기 플로우차트로 스토리 연결 & 깨진 점프 점검하기",
    detail: "모든 label과 menu 분기를 자동으로 시각화하고, 노드를 클릭해 해당 파일 위치로 돌아옵니다.",
    actionLabel: "플로우차트 보기",
    action: "graph",
  },
  {
    id: "connect_engine",
    title: "6. Rust 가속 Ren'Py 8.6.2 엔진 연결하기",
    detail: "Windows에서 renpy-rust-loader 폴더 또는 renpy.exe 경로를 설정하면 상단 ▶ 실행 버튼으로 바로 플레이됩니다.",
    actionLabel: "엔진 설정 열기",
    action: "settings",
  },
];

export function LearningHub() {
  const {
    completedChecklistIds,
    toggleChecklistItem,
    openFile,
    insertSnippetAndFocus,
    setWorkspace,
    setSidebarTab,
    setSettingsOpen,
  } = useEditorStore();

  const [tab, setTab] = useState<LearnTab>("structure");
  const [selectedFolderId, setSelectedFolderId] = useState("script");
  const [samplePath, setSamplePath] = useState("images/eileen/happy_01.png");

  const selectedFolder = FOLDER_ENTRIES.find((f) => f.id === selectedFolderId) ?? FOLDER_ENTRIES[0];
  const convertedTag = useMemo(() => deriveImageSpec(samplePath), [samplePath]);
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

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-studio-bg overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 border-b border-studio-border bg-gradient-to-r from-indigo-950/60 via-studio-panel to-slate-900 shrink-0 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-amber-400" />
            <h1 className="text-lg font-bold text-white">초보자 학습 가이드</h1>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30">
              Ren&apos;Py 구조 &amp; Studio 입문
            </span>
          </div>
          <p className="text-xs text-studio-muted">
            코드를 전혀 몰라도 Ren&apos;Py 프로젝트 구조, 핵심 문법, 그리고 이 에디터 사용법을 직접 클릭하고 삽입하며 배울 수 있습니다.
          </p>
        </div>

        <div className="flex items-center gap-1 bg-studio-bg/80 p-1 rounded-xl border border-studio-border">
          {(
            [
              ["structure", "1. Ren'Py 구조 이해", Folder],
              ["syntax", "2. 핵심 문법 6단계 실습", Code2],
              ["guide", "3. 에디터 사용법 · 단축키", Sparkles],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                tab === id
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-studio-muted hover:text-slate-100"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="max-w-6xl mx-auto">
          {tab === "structure" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Interactive folder tree */}
              <div className="lg:col-span-5 rounded-xl border border-studio-border bg-studio-panel p-4 space-y-2">
                <div className="text-xs font-semibold text-white mb-2 flex items-center gap-1.5">
                  <FolderOpen className="w-4 h-4 text-cyan-400" />
                  <span>폴더 / 파일을 클릭해서 역할 보기</span>
                </div>
                <div className="space-y-1">
                  {FOLDER_ENTRIES.map((item) => {
                    const active = item.id === selectedFolderId;
                    return (
                      <button
                        key={item.id}
                        onClick={() => setSelectedFolderId(item.id)}
                        style={{ paddingLeft: `${12 + item.depth * 20}px` }}
                        className={`w-full text-left pr-3 py-2 rounded-lg text-xs flex items-center justify-between transition ${
                          active
                            ? "bg-indigo-600/25 text-white border border-indigo-500/50"
                            : "text-slate-300 border border-transparent hover:bg-studio-surface"
                        }`}
                      >
                        <span className="flex items-center gap-2 font-mono">
                          {item.isDir ? (
                            <Folder className="w-3.5 h-3.5 text-amber-400" />
                          ) : (
                            <Code2 className="w-3.5 h-3.5 text-cyan-400" />
                          )}
                          <span>{item.path}</span>
                        </span>
                        <span className="text-[10px] text-studio-muted">{item.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Detail panel + interactive image tag converter */}
              <div className="lg:col-span-7 space-y-4">
                <div className="rounded-xl border border-studio-border bg-studio-panel p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <code className="px-2 py-1 rounded bg-studio-bg text-cyan-300 text-xs font-bold">
                        {selectedFolder.path}
                      </code>
                      <h2 className="text-base font-bold text-white">{selectedFolder.title}</h2>
                    </div>
                  </div>
                  <p className="text-sm text-slate-200 leading-relaxed">{selectedFolder.role}</p>
                  <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-200 flex items-start gap-2">
                    <Lightbulb className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                    <span>{selectedFolder.tip}</span>
                  </div>
                  <pre className="rounded-lg bg-[#0a0e16] border border-studio-border p-3 text-xs font-mono text-indigo-200 overflow-x-auto leading-relaxed">
                    {selectedFolder.example}
                  </pre>
                </div>

                <div className="rounded-xl border border-indigo-500/40 bg-studio-panel p-5 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Wand2 className="w-4 h-4 text-indigo-400" />
                    <span>자동 이미지 태그 변환 체험기</span>
                  </div>
                  <p className="text-xs text-studio-muted">
                    <code className="text-cyan-300">game/images/</code> 안의 파일 경로를 입력하면 Ren&apos;Py가 자동으로 만드는 이미지 태그와 호출 코드를 바로 확인할 수 있습니다.
                  </p>
                  <input
                    value={samplePath}
                    onChange={(e) => setSamplePath(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-studio-bg border border-studio-border text-xs font-mono text-white"
                    placeholder="images/bg/classroom_evening.png"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-[#0a0e16] border border-studio-border p-3">
                      <div className="text-[10px] text-studio-muted mb-1">배경으로 쓸 때</div>
                      <code className="text-emerald-300 font-mono">scene {convertedTag.spec} with fade</code>
                    </div>
                    <div className="rounded-lg bg-[#0a0e16] border border-studio-border p-3">
                      <div className="text-[10px] text-studio-muted mb-1">캐릭터로 띄울 때</div>
                      <code className="text-sky-300 font-mono">show {convertedTag.spec} at center</code>
                    </div>
                  </div>
                  <div className="text-[11px] text-studio-muted">
                    인식된 태그: <code className="text-white">{convertedTag.tag}</code> · 속성:{" "}
                    <code className="text-indigo-300">[{convertedTag.attrs.join(", ")}]</code>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "syntax" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {SYNTAX_LESSONS.map((lesson) => (
                <article
                  key={lesson.id}
                  className="rounded-xl border border-studio-border bg-studio-panel p-4 flex flex-col gap-3 hover:border-indigo-500/50 transition"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-indigo-600/30 border border-indigo-400/50 text-indigo-200 text-xs font-bold flex items-center justify-center shrink-0">
                        {lesson.step}
                      </span>
                      <h3 className="text-sm font-bold text-white">{lesson.title}</h3>
                    </div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-studio-surface text-cyan-300 border border-studio-border">
                      {lesson.previewBadge}
                    </span>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">{lesson.desc}</p>

                  <pre className="rounded-lg bg-[#0a0e16] border border-studio-border p-3 text-[11px] font-mono text-amber-200 overflow-x-auto leading-relaxed">
                    {lesson.code}
                  </pre>

                  <div className="rounded-lg bg-studio-surface/60 border border-studio-border/80 px-3 py-2 text-[11px] text-slate-200">
                    <span className="text-emerald-400 font-semibold mr-1.5">결과:</span>
                    {lesson.previewText}
                  </div>

                  <div className="mt-auto pt-1 flex items-center gap-2">
                    <button
                      onClick={() => void openFile(lesson.sampleFile, lesson.sampleLine)}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-studio-elevated hover:bg-slate-600 text-xs text-slate-100 flex items-center justify-center gap-1 transition"
                    >
                      <ArrowRight className="w-3.5 h-3.5 text-cyan-400" />
                      <span>샘플에서 보기</span>
                    </button>
                    <button
                      onClick={() => void insertSnippetAndFocus(lesson.code)}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center justify-center gap-1 transition"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>에디터에 예시 삽입</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {tab === "guide" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Interactive checklist */}
              <div className="lg:col-span-7 rounded-xl border border-studio-border bg-studio-panel p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-white">따라하기 체크리스트</h2>
                    <p className="text-[11px] text-studio-muted mt-0.5">완료 상태는 브라우저/앱에 자동 저장됩니다.</p>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold text-emerald-300">
                      {completedChecklistIds.length} / {CHECKLIST_ITEMS.length}
                    </div>
                    <div className="text-[10px] text-studio-muted">{progressPct}% 완료</div>
                  </div>
                </div>

                <div className="h-2 rounded-full bg-studio-bg overflow-hidden border border-studio-border">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>

                <div className="space-y-2.5">
                  {CHECKLIST_ITEMS.map((item) => {
                    const done = completedChecklistIds.includes(item.id);
                    return (
                      <div
                        key={item.id}
                        className={`p-3 rounded-lg border flex items-start gap-3 transition ${
                          done
                            ? "bg-emerald-950/25 border-emerald-500/30"
                            : "bg-studio-surface/50 border-studio-border"
                        }`}
                      >
                        <button
                          onClick={() => toggleChecklistItem(item.id)}
                          className="mt-0.5 shrink-0 text-emerald-400 hover:scale-110 transition"
                          title={done ? "완료 해제" : "완료 표시"}
                        >
                          {done ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5 text-studio-muted" />}
                        </button>
                        <div className="flex-1 min-w-0">
                          <div className={`text-xs font-semibold ${done ? "text-emerald-200 line-through" : "text-white"}`}>
                            {item.title}
                          </div>
                          <p className="text-[11px] text-studio-muted mt-0.5 leading-relaxed">{item.detail}</p>
                        </div>
                        <button
                          onClick={() => runAction(item.action)}
                          className="px-2.5 py-1 rounded-md bg-indigo-600/25 hover:bg-indigo-600/45 text-indigo-200 text-[11px] font-medium shrink-0 transition"
                        >
                          {item.actionLabel}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Shortcuts & Rust loader guide */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-xl border border-studio-border bg-studio-panel p-5 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Keyboard className="w-4 h-4 text-cyan-400" />
                    <span>단축키</span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {[
                      ["Ctrl + S", "현재 스크립트 저장"],
                      ["Ctrl + Z / Y", "실행 취소 / 다시 실행"],
                      ["Ctrl + Space", "캐릭터·이미지·라벨 자동완성"],
                      ["Ctrl + O", "Ren'Py 프로젝트 폴더 열기"],
                    ].map(([key, desc]) => (
                      <div key={key} className="flex items-center justify-between py-1.5 border-b border-studio-border/50 last:border-0">
                        <kbd className="px-2 py-0.5 rounded bg-studio-bg border border-studio-border font-mono text-[11px] text-amber-200">
                          {key}
                        </kbd>
                        <span className="text-slate-300">{desc}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-amber-500/30 bg-studio-panel p-5 space-y-2.5">
                  <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
                    <Zap className="w-4 h-4" />
                    <span>Rust 가속 Ren&apos;Py 8.6.2 연결</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    앞서 만든 <code className="text-cyan-300">afternoon917/renpy-rust-loader</code>를 상단 <b>설정</b>에서 지정하면, 게임 실행 시 이미지 바운딩 박스·알파 처리·폴더 스캔을 Rust SIMD로 가속할 수 있습니다.
                  </p>
                  <p className="text-[11px] text-studio-muted">
                    툴바의 <b>Rust 가속 / 순정 모드</b> 버튼은 내부적으로 <code className="text-amber-200">RENPY_RUST_DISABLE</code> 환경 변수를 전환합니다.
                  </p>
                  <button
                    onClick={() => setSettingsOpen(true)}
                    className="w-full py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-semibold transition"
                  >
                    엔진 설정 열기
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
