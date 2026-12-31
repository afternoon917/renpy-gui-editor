import { describe, expect, it } from "vitest";
import {
  applyEditPatch,
  buildFlowGraphFromFiles,
  deriveImageSpec,
  evaluateSceneState,
  parseScript,
} from "./renpyParser";
import { buildTimelineData } from "./timeline";
import type { ProjectIndex } from "./types";

describe("renpyParser lossless round-trip & analysis", () => {
  it("preserves comments, python code, and CRLF when patching a single dialogue line", () => {
    const src =
      '# top comment\r\ndefine e = Character("에일린", color="#a5b4fc")\r\nlabel start:\r\n    $ score = 42\r\n    e "안녕!"\r\n    # bottom note\r\n';
    const blocks = parseScript(src);
    const dlg = blocks.find((b) => b.kind.type === "dialogue");
    expect(dlg?.start_line).toBe(5);

    const out = applyEditPatch(src, {
      op: "replace_kind",
      start_line: dlg!.start_line,
      end_line: dlg!.end_line,
      indent: dlg!.indent,
      kind: { type: "dialogue", speaker: "e", attrs: [], text: "수정된 대사", transition: null },
    });

    expect(out).toContain("# top comment\r\n");
    expect(out).toContain("    $ score = 42\r\n");
    expect(out).toContain('    e "수정된 대사"\r\n');
    expect(out).toContain("    # bottom note\r\n");
  });

  it("derives automatic Ren'Py image tags from the file name only", () => {
    expect(deriveImageSpec("images/eileen/Eileen happy_01.png")).toEqual({
      spec: "eileen happy_01",
      tag: "eileen",
      attrs: ["happy_01"],
    });
  });

  it("replays cumulative scene state including menu choices and line tracking", () => {
    const src = [
      'define e = Character("에일린", color="#a5b4fc", image="eileen")',
      "label start:",
      "    scene bg classroom with fade",
      "    show eileen happy at left",
      '    e "안녕?"',
      "    menu:",
      '        "옥상 가기":',
      "            jump rooftop",
    ].join("\n");

    const idx: ProjectIndex = {
      root_path: "/sample",
      game_path: "/sample/game",
      name: "sample",
      scripts: [],
      images: [
        {
          rel_path: "images/bg classroom.png",
          abs_path: "/x/bg.png",
          spec: "bg classroom",
          tag: "bg",
          attrs: ["classroom"],
          explicit_def: false,
          is_gui: false,
        },
        {
          rel_path: "images/eileen happy.png",
          abs_path: "/x/e.png",
          spec: "eileen happy",
          tag: "eileen",
          attrs: ["happy"],
          explicit_def: false,
          is_gui: false,
        },
      ],
      audio: [],
      characters: [{ var_name: "e", display_name: "에일린", color: "#a5b4fc", image_tag: "eileen", file: "script.rpy", line: 1 }],
    };

    const stMenu = evaluateSceneState(idx, src, 6);
    expect(stMenu.background_spec).toBe("bg classroom");
    expect(stMenu.background_line).toBe(3);
    expect(stMenu.characters[0]?.tag).toBe("eileen");
    expect(stMenu.characters[0]?.source_line).toBe(4);
    expect(stMenu.active_menu_choices).toHaveLength(1);
    expect(stMenu.active_menu_choices[0].jump_target).toBe("rooftop");
  });

  it("parses standalone with fade, speaker menu caption, display_name fallback, and carries bg/bgm across labels", () => {
    const src = [
      'define s = Character(_("Sylvie"), color="#c8ffc8")',
      "label start:",
      '    play music "illurock.opus"',
      "    scene bg uni",
      "    with fade",
      "    show sylvie green normal",
      "    with dissolve",
      "    menu:",
      '        s "Sure, but what\'s a \\"visual novel?\\""',
      '        "It\'s a videogame.":',
      "            jump game",
      "label rightaway:",
      '    s "Hi there!"',
    ].join("\n");

    const blocks = parseScript(src);
    const transitions = blocks.filter((b) => b.kind.type === "transition");
    expect(transitions).toHaveLength(2);
    expect(transitions[0].kind.type === "transition" && transitions[0].kind.effect).toBe("fade");

    const menuBlock = blocks.find((b) => b.kind.type === "menu");
    expect(menuBlock?.kind.type).toBe("menu");
    if (menuBlock?.kind.type === "menu") {
      expect(menuBlock.kind.caption_speaker).toBe("s");
      expect(menuBlock.kind.choices[0].jump_target).toBe("game");
    }

    const idx: ProjectIndex = {
      root_path: "/the_question",
      game_path: "/the_question/game",
      name: "The Question",
      scripts: [],
      images: [
        {
          rel_path: "images/bg uni.jpg",
          abs_path: "/x/bg_uni.jpg",
          spec: "bg uni",
          tag: "bg",
          attrs: ["uni"],
          explicit_def: false,
          is_gui: false,
        },
        {
          rel_path: "images/sylvie green normal.png",
          abs_path: "/x/sylvie.png",
          spec: "sylvie green normal",
          tag: "sylvie",
          attrs: ["green", "normal"],
          explicit_def: false,
          is_gui: false,
        },
      ],
      audio: [],
      characters: [{ var_name: "s", display_name: "Sylvie", color: "#c8ffc8", image_tag: null, file: "script.rpy", line: 1 }],
    };

    const stRightaway = evaluateSceneState(idx, src, 13);
    expect(stRightaway.background_spec).toBe("bg uni");
    expect(stRightaway.background_line).toBe(4);
    expect(stRightaway.bgm_file).toBe("illurock.opus");
    expect(stRightaway.bgm_line).toBe(3);

    const stSpeak = evaluateSceneState(idx, src, 13);
    expect(stSpeak.speaker_name).toBe("Sylvie");
  });

  it("ignores Screen Language label widgets inside screen blocks and skips tl/ files in flow graph", () => {
    const g = buildFlowGraphFromFiles({
      "script.rpy": "label start:\n    jump ch2\n    jump missing_lbl\n",
      "ch2.rpy": "label ch2:\n    return\n",
      "screens.rpy": "screen history():\n    label h.who:\n        text 'x'\n",
      "tl/korean/script.rpy": "label start:\n    return\n",
    });
    expect(g.nodes.some((n) => n.label_name === "start" && n.is_entry)).toBe(true);
    expect(g.nodes.some((n) => n.label_name === "missing_lbl" && n.missing)).toBe(true);
    expect(g.nodes.some((n) => n.label_name === "h.who")).toBe(false);
    expect(g.warnings.some((w) => w.kind === "broken_jump")).toBe(true);
  });

  it("builds timeline flags and scene bands with visual/dialogue filtering and label scoping", () => {
    const src = [
      "label start:",
      '    play music "illurock.opus"',
      "    scene bg lecturehall",
      "    with fade",
      '    "Intro narration."',
      "    show sylvie green normal",
      "label next_scene:",
      "    scene bg uni",
      '    "Walked outside."',
    ].join("\n");

    const blocks = parseScript(src);
    const allData = buildTimelineData(blocks, 5, "file", "all");
    expect(allData.sceneBands).toHaveLength(2);
    expect(allData.sceneBands[0].spec).toBe("bg lecturehall");
    expect(allData.sceneBands[1].spec).toBe("bg uni");
    expect(allData.flags.some((f) => f.kind === "transition")).toBe(true);
    expect(allData.flags.some((f) => f.kind === "audio")).toBe(true);

    const visualOnly = buildTimelineData(blocks, 5, "file", "visual");
    expect(visualOnly.flags.every((f) => f.isVisualTransition)).toBe(true);
    expect(visualOnly.flags.some((f) => f.kind === "dialogue")).toBe(false);
    expect(visualOnly.flags.some((f) => f.kind === "audio")).toBe(false);

    const labelScoped = buildTimelineData(blocks, 8, "label", "all");
    expect(labelScoped.scopeLabel).toBe("label next_scene");
    expect(labelScoped.sceneBands.some((b) => b.spec === "bg uni")).toBe(true);
  });

  it("preserves menu bodies, Character kwargs/_(), label params, and inline comments in replace_kind", () => {
    const src = [
      "# 서식 보존 시험 원고",
      'define s = Character("실비", color="#c8ffc8", what_prefix="「", what_suffix="」", ctc="ctc_blink")',
      'define e = Character(_("Eileen"), color="#ffffff")',
      "default love = 0",
      "",
      'label start(day=1, route="A"):',
      '    s "안녕, 오랜만이야."  # 톤: 밝게',
      "    menu where_to:",
      '        "어디로 갈까?"',
      "",
      '        "학교로 간다.":',
      "            # 호감도 이벤트",
      "            $ love += 1",
      '            s "좋아, 학교로 가자."',
      "            jump school",
      "",
      '        "집으로 간다." if love > 0:',
      '            "우리는 집으로 돌아갔다."',
      "            $ day += 1",
      "    return",
      "",
      "label school:",
      "    return",
      "",
    ].join("\n");
    const blocks = parseScript(src);
    const menu = blocks.find((b) => b.kind.type === "menu")!;
    if (menu.kind.type !== "menu") throw new Error("expected menu");
    const nextChoices = menu.kind.choices.map((c, i) => (i === 0 ? { ...c, text: "학교에 간다." } : { ...c }));
    const menuOut = applyEditPatch(src, {
      op: "replace_kind",
      start_line: menu.start_line,
      end_line: menu.end_line,
      indent: menu.indent,
      kind: { ...menu.kind, choices: nextChoices },
    });
    expect(menuOut).toContain("    menu where_to:\n");
    expect(menuOut).toContain('        "학교에 간다.":\n');
    expect(menuOut).toContain("            # 호감도 이벤트\n");
    expect(menuOut).toContain("            $ love += 1\n");
    expect(menuOut).toContain('        "집으로 간다." if love > 0:\n');
    expect(menuOut).toContain("            $ day += 1\n");
    const changedLines = src.split("\n").filter((l, i) => l !== menuOut.split("\n")[i]);
    expect(changedLines).toHaveLength(1);

    const charS = blocks.find((b) => b.kind.type === "define_character" && b.kind.var_name === "s")!;
    const charSOut = applyEditPatch(src, {
      op: "replace_kind",
      start_line: charS.start_line,
      end_line: charS.end_line,
      indent: charS.indent,
      kind: { type: "define_character", var_name: "s", display_name: "실비아", color: "#c8ffc8", image_tag: null },
    });
    expect(charSOut).toContain(
      'define s = Character("실비아", color="#c8ffc8", what_prefix="「", what_suffix="」", ctc="ctc_blink")',
    );

    const charE = blocks.find((b) => b.kind.type === "define_character" && b.kind.var_name === "e")!;
    const charEOut = applyEditPatch(src, {
      op: "replace_kind",
      start_line: charE.start_line,
      end_line: charE.end_line,
      indent: charE.indent,
      kind: { type: "define_character", var_name: "e", display_name: "Eileen2", color: "#112233", image_tag: null },
    });
    expect(charEOut).toContain('define e = Character(_("Eileen2"), color="#112233")');

    const lbl = blocks.find((b) => b.kind.type === "label" && b.kind.name === "start")!;
    const lblOut = applyEditPatch(src, {
      op: "replace_kind",
      start_line: lbl.start_line,
      end_line: lbl.end_line,
      indent: lbl.indent,
      kind: { type: "label", name: "begin" },
    });
    expect(lblOut).toContain('label begin(day=1, route="A"):');

    const dlg = blocks.find((b) => b.kind.type === "dialogue")!;
    const dlgOut = applyEditPatch(src, {
      op: "replace_kind",
      start_line: dlg.start_line,
      end_line: dlg.end_line,
      indent: dlg.indent,
      kind: { type: "dialogue", speaker: "s", attrs: [], text: "안녕, 반가워.", transition: null },
    });
    expect(dlgOut).toContain('    s "안녕, 반가워."  # 톤: 밝게');
  });

  it("preserves R-3 call args/from, choice args+if, variable color, and audio clauses in replace_kind", () => {
    const src = [
      'define s = Character("실비", color=my_color, what_italic=True)',
      "label start:",
      '    play music "illurock.opus" volume 0.5 fadein 1.0 if_changed',
      "    call shop(1, 2) from _call_shop",
      "    menu:",
      '        "학교로 간다." (icon="school") if love > 0:',
      "            call talk(1) from _call_talk",
      "    return",
      "",
    ].join("\n");
    const blocks = parseScript(src);

    // R-3a: call with args and from clause
    const callBlk = blocks.find((b) => b.kind.type === "call")!;
    expect(callBlk.kind).toEqual({ type: "call", target: "shop" });
    const callOut = applyEditPatch(src, {
      op: "replace_kind",
      start_line: callBlk.start_line,
      end_line: callBlk.end_line,
      indent: callBlk.indent,
      kind: { type: "call", target: "market" },
    });
    expect(callOut).toContain("    call market(1, 2) from _call_shop\n");

    // R-3b: menu choice with parenthesized args and if condition (+ call inside choice body)
    const menuBlk = blocks.find((b) => b.kind.type === "menu")!;
    if (menuBlk.kind.type !== "menu") throw new Error("expected menu");
    expect(menuBlk.kind.choices[0].condition).toBe("love > 0");
    expect(menuBlk.kind.choices[0].call_target).toBe("talk");
    const menuOut = applyEditPatch(src, {
      op: "replace_kind",
      start_line: menuBlk.start_line,
      end_line: menuBlk.end_line,
      indent: menuBlk.indent,
      kind: {
        ...menuBlk.kind,
        choices: [{ ...menuBlk.kind.choices[0], text: "학교에 간다." }],
      },
    });
    expect(menuOut).toContain('        "학교에 간다." (icon="school") if love > 0:\n');
    const menuCondOut = applyEditPatch(src, {
      op: "replace_kind",
      start_line: menuBlk.start_line,
      end_line: menuBlk.end_line,
      indent: menuBlk.indent,
      kind: {
        ...menuBlk.kind,
        choices: [{ ...menuBlk.kind.choices[0], text: "학교에 간다.", condition: "love >= 2", call_target: "chat" }],
      },
    });
    expect(menuCondOut).toContain('        "학교에 간다." (icon="school") if love >= 2:\n');
    expect(menuCondOut).toContain("            call chat(1) from _call_talk\n");

    // R-3c: Character variable color (non-quoted) preserved when color draft is null
    const charBlk = blocks.find((b) => b.kind.type === "define_character")!;
    expect(charBlk.kind.type === "define_character" && charBlk.kind.color).toBeNull();
    const charOut = applyEditPatch(src, {
      op: "replace_kind",
      start_line: charBlk.start_line,
      end_line: charBlk.end_line,
      indent: charBlk.indent,
      kind: { type: "define_character", var_name: "s", display_name: "실비아", color: null, image_tag: null },
    });
    expect(charOut).toContain('define s = Character("실비아", color=my_color, what_italic=True)\n');

    // R-3d: audio extra clauses (volume, if_changed) preserved while updating fadein
    const audioBlk = blocks.find((b) => b.kind.type === "audio")!;
    if (audioBlk.kind.type !== "audio") throw new Error("expected audio");
    const audioOut = applyEditPatch(src, {
      op: "replace_kind",
      start_line: audioBlk.start_line,
      end_line: audioBlk.end_line,
      indent: audioBlk.indent,
      kind: { ...audioBlk.kind, fadein: "2.0" },
    });
    expect(audioOut).toContain('    play music "illurock.opus" volume 0.5 fadein 2.0 if_changed\n');

    // call expression should stay raw_code
    const exprBlocks = parseScript("    call expression target_var from _call_expr\n");
    expect(exprBlocks[0].kind.type).toBe("raw_code");
  });
});

import {
  getThemeMeta,
  isValidThemeId,
  loadSavedThemeId,
  resolveThemeId,
  THEME_FAMILIES,
  THEME_STORAGE_KEY,
  UI_THEMES,
} from "./themes";

describe("UI theme registry", () => {
  it("registers all 7 themes in gallery order with Primer Light/Dark as default", () => {
    const ids = UI_THEMES.map((t) => t.id);
    expect(ids).toEqual([
      "primer-light",
      "primer-dark",
      "spectrum",
      "spectrum-dark",
      "paper",
      "win98",
      "psone",
    ]);
    expect(getThemeMeta("primer-light").isDefault).toBe(true);
    expect(getThemeMeta("primer-dark").isDefault).toBe(true);
    expect(getThemeMeta("primer-dark").isDark).toBe(true);
    expect(getThemeMeta("win98").name).toBe("'98");
    expect(getThemeMeta("psone").name).toBe("PSX");
    expect(getThemeMeta("psone").isDark).toBe(true);
    expect(isValidThemeId("spectrum")).toBe(true);
    expect(getThemeMeta("spectrum").isDark).toBe(false);
    expect(isValidThemeId("spectrum-dark")).toBe(true);
    expect(getThemeMeta("spectrum-dark").isDark).toBe(true);
    expect(isValidThemeId("win7")).toBe(false);
    expect(isValidThemeId("ds")).toBe(false);
    expect(isValidThemeId("blades-light")).toBe(false);
    expect(isValidThemeId("blades-dark")).toBe(false);
    expect(isValidThemeId("unknown")).toBe(false);
  });

  it("exposes 5 theme families and resolves light/dark/system color modes", () => {
    expect(THEME_FAMILIES.map((f) => f.id)).toEqual(["primer", "spectrum", "paper", "win98", "psone"]);
    expect(resolveThemeId("primer", "light", true)).toBe("primer-light");
    expect(resolveThemeId("primer", "dark", false)).toBe("primer-dark");
    expect(resolveThemeId("primer", "system", true)).toBe("primer-dark");
    expect(resolveThemeId("primer", "system", false)).toBe("primer-light");
    expect(resolveThemeId("spectrum", "dark", false)).toBe("spectrum-dark");
    expect(resolveThemeId("spectrum", "system", false)).toBe("spectrum");
    expect(resolveThemeId("paper", "dark", true)).toBe("paper");
    expect(resolveThemeId("win98", "dark", true)).toBe("win98");
    expect(resolveThemeId("psone", "light", false)).toBe("psone");
  });

  it("migrates legacy blades IDs and falls back safely for removed win7/ds IDs", () => {
    const store = new Map<string, string>();
    const prev = (globalThis as { localStorage?: Storage }).localStorage;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      },
    });
    try {
      store.set(THEME_STORAGE_KEY, "blades-light");
      expect(loadSavedThemeId()).toBe("primer-light");
      store.set(THEME_STORAGE_KEY, "blades-dark");
      expect(loadSavedThemeId()).toBe("primer-dark");
      store.set(THEME_STORAGE_KEY, "win7");
      expect(["primer-light", "primer-dark"]).toContain(loadSavedThemeId());
      store.set(THEME_STORAGE_KEY, "ds");
      expect(["primer-light", "primer-dark"]).toContain(loadSavedThemeId());
    } finally {
      Object.defineProperty(globalThis, "localStorage", { configurable: true, value: prev });
    }
  });
});

describe("buildFlowGraphFromFiles endings and preview text", () => {
  it("preserves long dialogues beyond 48 chars and attaches END nodes with the branch's last dialogue", () => {
    const longLine =
      "It is only when I hear the sounds of shuffling feet and distant laughter that I realize how late it has truly become.";
    const graph = buildFlowGraphFromFiles({
      "script.rpy": [
        "label start:",
        `    "${longLine}"`,
        "    menu:",
        '        "Go now":',
        "            jump marry",
        '        "Wait":',
        "            jump later",
        "label marry:",
        '    "Happy forever."',
        '    "{b}Good Ending.{/b}"',
        "    return",
        "label later:",
        '    "Too timid."',
        '    "Bad Ending."',
        "    return",
      ].join("\n"),
    });

    const start = graph.nodes.find((n) => n.label_name === "start");
    expect(start?.preview_text).toBe(longLine);

    const endings = graph.nodes.filter((n) => n.is_ending);
    expect(endings).toHaveLength(2);
    expect(endings.map((n) => n.preview_text).sort()).toEqual(["Bad Ending.", "Good Ending."]);
    expect(graph.warnings).toEqual([]);
  });
});
