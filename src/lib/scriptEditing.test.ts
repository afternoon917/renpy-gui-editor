import { describe, expect, it, vi } from "vitest";
import * as parser from "./renpyParser";
import { analyzeCharacterProfile } from "./characterProfile";
import type { BlockKind, ImageAsset, MenuChoice } from "./types";

vi.mock("./renpyParser", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./renpyParser")>();
  return { ...mod, parseScript: vi.fn(mod.parseScript) };
});

const { applyEditPatch, buildFlowGraphFromFiles, deriveImageSpec, expandedBlockRange, formatBlock, moveResultLine, parseScript, resolveImageAsset } = parser;

function replaceKind(src: string, idx: number, change: (k: any) => object): string {
  const b = parseScript(src)[idx];
  return applyEditPatch(src, {
    op: "replace_kind",
    start_line: b.start_line,
    end_line: b.end_line,
    indent: b.indent,
    kind: { ...b.kind, ...change(b.kind) } as BlockKind,
  });
}
const del = (src: string, start: number, end = start) => applyEditPatch(src, { op: "delete", start_line: start, end_line: end });
const move = (src: string, start: number, target: number, end = start) =>
  applyEditPatch(src, { op: "move", src_start: start, src_end: end, target_after_line: target });

describe("string escapes", () => {
  it("writes back escapes the form shows verbatim", () => {
    for (const line of [String.raw`e "100\% \{b} \[x] \u2014 a\ b"`, String.raw`e "a\\b \"q\" \n"`, String.raw`e "\\\\%\\n\\"`]) {
      expect(formatBlock(parseScript(line)[0].kind, 0)).toBe(line);
    }
  });

  it("keeps the original literal when only the rest of the line changes", () => {
    const src = String.raw`e 'it\'s \d 100\%' with fade  # 메모`;
    expect(replaceKind(src, 0, () => ({ speaker: "f" }))).toBe(src.replace(/^e/, "f"));
  });

  it("round-trips backslashes typed by the user", () => {
    for (const text of ["C:\\temp\\", "\\(^o^)/", "a\\\\b", 'x\\"']) {
      const line = formatBlock({ type: "dialogue", speaker: null, attrs: [], text, transition: null }, 0);
      expect(parseScript(line)[0].kind).toMatchObject({ type: "dialogue", text });
    }
    expect(parser.escapeRenpyString("\\(^o^)/")).toBe("\\\\(^o^)/");
  });
});

describe("menu choice targets", () => {
  const menu = (body: string[]) => ["label a:", "    menu:", '        "A":', ...body.map((l) => `            ${l}`), "    return", ""].join("\n");
  const edit = (src: string, change: Partial<MenuChoice>) => replaceKind(src, 1, (k) => ({ choices: [{ ...k.choices[0], ...change }] }));
  const choice = (src: string) => {
    const k = parseScript(src)[1].kind;
    if (k.type !== "menu") throw new Error("expected menu");
    return k.choices[0];
  };

  it("ignores jumps nested in if blocks and adds new ones at the body indent", () => {
    const src = menu(["if x:", "    jump good", "else:", "    call bad"]);
    expect(choice(src)).toMatchObject({ jump_target: null, call_target: null });
    expect(edit(src, { jump_target: "end" })).toBe(menu(["if x:", "    jump good", "else:", "    call bad", "jump end"]));
  });

  it("still links nested branches in the flow graph", () => {
    const g = buildFlowGraphFromFiles({ "a.rpy": menu(["if x:", "    jump good"]) + "label good:\n    return\n" });
    expect(g.edges.some((e) => e.kind === "menu" && e.target === "label:good")).toBe(true);
    expect(g.warnings.some((w) => w.kind === "orphan_label" && w.message.includes("good"))).toBe(false);
  });

  it("replaces a trailing return and never leaves an empty body", () => {
    expect(edit(menu(['"x"', "return"]), { jump_target: "end" })).toBe(menu(['"x"', "jump end"]));
    expect(edit(menu(['"x"', "return"]), { call_target: "sub" })).toBe(menu(['"x"', "call sub", "return"]));
    expect(edit(menu(["jump b"]), { jump_target: null })).toBe(menu(["pass"]));
  });
});

describe("character arguments", () => {
  it("reads only exact top-level color/image", () => {
    const kind = parseScript('define a = Character("A", what_color="#000", show_side_image="s", ctc=f(color="#111"))')[0].kind;
    expect(kind).toMatchObject({ color: null, image_tag: null });
    expect(parseScript(`define a = Character("A", what_color="#000", color = '#fff')`)[0].kind).toMatchObject({ color: "#fff" });
  });

  it("keeps an expression color", () => {
    const src = 'define a = Character("A", color=gui.accent_color, who_color="#000")';
    expect(replaceKind(src, 0, () => ({ display_name: "B" }))).toBe(src.replace('"A"', '"B"'));
  });
});

describe("name validation", () => {
  const ok: BlockKind[] = [
    ...["start", "시작", ".local", "start.local"].map((name) => ({ type: "label", name }) as BlockKind),
    ...["start", ".local", "expression target"].map((target) => ({ type: "jump", target }) as BlockKind),
    ...["foo", "foo(1, x=(2))", "foo(1) from _c", "foo from _c", "expression x"].map((target) => ({ type: "call", target }) as BlockKind),
  ];
  const bad: BlockKind[] = [
    ...["my scene", "1st", "a-b", "a:", ""].map((name) => ({ type: "label", name }) as BlockKind),
    ...["two words", "foo(1)", "a-b"].map((target) => ({ type: "jump", target }) as BlockKind),
    ...["two words", "foo(1", "foo(1) x"].map((target) => ({ type: "call", target }) as BlockKind),
    { type: "menu", caption: null, caption_speaker: null, choices: [] },
  ];
  it("accepts Ren'Py names and rejects the rest", () => {
    for (const kind of ok) expect(() => formatBlock(kind, 0), JSON.stringify(kind)).not.toThrow();
    for (const kind of bad) expect(() => formatBlock(kind, 0), JSON.stringify(kind)).toThrow();
    const src = 'label a:\n    menu:\n        "A":\n            pass\n';
    expect(() => replaceKind(src, 1, () => ({ choices: [] }))).toThrow(/선택지/);
    expect(() => replaceKind(src, 0, () => ({ name: "my scene" }))).toThrow(/라벨/);
  });
});

describe("structure-preserving block edits", () => {
  const src = [
    "label a:", // 1
    "    if x:", // 2
    '        "1"', // 3
    "    else:", // 4
    '        "2"', // 5
    '    "3"', // 6
    "    show e:", // 7
    "        linear 1 xpos 0", // 8
    "    return", // 9
    "",
  ].join("\n");
  const lines = (out: string) => out.split("\n");

  it("fills an emptied body with pass", () => {
    expect(lines(del(src, 3)).slice(1, 4)).toEqual(["    if x:", "        pass", "    else:"]);
    expect(del('label a:\n    menu:\n        "A":\n            jump b\n', 4)).toBe('label a:\n    menu:\n        "A":\n            pass\n');
  });

  it("removes a header with its body but only the line of a label", () => {
    expect(del(src, 4)).toBe(src.replace('    else:\n        "2"\n', ""));
    expect(del(src, 7)).toBe(src.replace("    show e:\n        linear 1 xpos 0\n", ""));
    expect(del("label a:\n    pass\nlabel b:\n    return\n", 3)).toBe("label a:\n    pass\n    return\n");
    expect(expandedBlockRange(src, 4, 4)).toEqual([4, 5]);
  });

  it("refuses to orphan else or to empty a menu", () => {
    expect(() => del(src, 2)).toThrow(/elif\/else/);
    expect(() => move(src, 2, 6)).toThrow(/elif\/else/);
    expect(() => move(src, 4, 6)).toThrow(/elif\/else/);
    expect(() => del('label a:\n    menu:\n        "A":\n            pass\n', 3)).toThrow(/선택지/);
  });

  it("refuses to delete a label whose body no other label can take", () => {
    expect(() => del('define e = Character("E")\n\nlabel start:\n    e "hi"\n    return\n', 3)).toThrow(/라벨 밖/);
    expect(() => del('define e = Character("E")\nlabel start:\n    return\n', 1, 2)).toThrow(/라벨 밖/);
    expect(() => del('label start:\n    e "hi"\n', 1)).toThrow(/라벨 밖/);
    expect(del("define a = 1\nlabel start:\n    return\n", 2, 3)).toBe("define a = 1\n");
  });

  it("only swaps lines when a move passes nothing but comments", () => {
    for (const ind of ["  ", "   ", "    ", "        "]) {
      const body = ind + ind;
      const head = `label start:\n${ind}if x:\n`;
      const [say, note, tail] = [`${body}e "hi"\n`, `${body}# note\n`, `${ind}return\n`];
      expect(move(head + say + note + tail, 3, 4)).toBe(head + note + say + tail);
      expect(move(head + note + say + tail, 4, 2)).toBe(head + say + note + tail);
    }
    expect(move('# Chapter 1\nlabel start:\n    e "hi"\n', 2, 0)).toBe('label start:\n# Chapter 1\n    e "hi"\n');
    expect(move('label start:\n    # note\n    e "hi"\n', 1, 2)).toBe('    # note\nlabel start:\n    e "hi"\n');
    expect(() => move('define a = 1\nlabel start:\n    e "hi"\n', 2, 0)).toThrow(/라벨 밖/);
  });

  it("re-indents moved blocks to where they land", () => {
    // Down out of else: the body gets pass and the line joins the label body.
    expect(lines(move(src, 5, 6)).slice(3, 7)).toEqual(["    else:", "        pass", '    "3"', '    "2"']);
    expect(moveResultLine(src, 5, 5, 6)).toBe(7);
    // Up past the last line of else.
    expect(lines(move(src, 6, 4)).slice(3, 6)).toEqual(["    else:", '        "3"', '        "2"']);
    // A header moves one row down together with its body.
    expect(lines(move(src, 7, 8)).slice(6, 9)).toEqual(["    return", "    show e:", "        linear 1 xpos 0"]);
    expect(() => move(src, 6, 7)).toThrow(/넣을 수 없습니다/);
  });

  it("indents structured inserts below a header and keeps explicit text as given", () => {
    const kind: BlockKind = { type: "scene", image_spec: "bg", transition: null };
    const ins = (after_line: number, indent: number) => lines(applyEditPatch(src, { op: "insert_kind_after", after_line, indent, kind }))[after_line];
    expect(ins(1, 0)).toBe("    scene bg");
    expect(ins(2, 4)).toBe("        scene bg");
    expect(ins(3, 4)).toBe("        scene bg");
    expect(ins(5, 4)).toBe("    scene bg");
    expect(ins(5, 8)).toBe("        scene bg");
    expect(lines(applyEditPatch(src, { op: "insert_after", after_line: 2, text: "  raw" }))[2]).toBe("  raw");
  });
});

describe("automatic image names", () => {
  it("uses only the file name", () => {
    const spec = (p: string) => deriveImageSpec(p).spec;
    expect(spec("images/bg/room.png")).toBe("room");
    expect(spec("images/Eileen_Happy.png")).toBe("eileen_happy");
    expect(spec("images/sylvie-smile.webp")).toBe("sylvie-smile");
    expect(spec("images/eileen happy@2.png")).toBe("eileen happy");
    expect(spec("images/eileen happy@1.5.png")).toBe("eileen happy");
    expect(spec("배경/교실 낮.png")).toBe("교실 낮");
  });

  it("does not fall back to gui files", () => {
    const img = (rel_path: string, is_gui: boolean): ImageAsset => ({ rel_path, abs_path: rel_path, ...deriveImageSpec(rel_path), explicit_def: false, is_gui });
    const images = [img("gui/bar/bar left.png", true), img("images/eileen happy.png", false)];
    expect(resolveImageAsset(images, "bar")).toBeNull();
    expect(resolveImageAsset(images, "eileen")?.rel_path).toBe("images/eileen happy.png");
  });
});

describe("character profiles", () => {
  it("parses each script once however many characters there are", () => {
    const files = { "once.rpy": 'label a:\n    a "hi"\n    b "yo"\n' };
    const def = (var_name: string) => ({ var_name, display_name: var_name, color: null, image_tag: null, file: "once.rpy", line: 1 });
    vi.mocked(parseScript).mockClear();
    const counts = ["a", "b", "c"].map((v) => analyzeCharacterProfile(def(v), files, []).dialogueCount);
    expect(counts).toEqual([1, 1, 0]);
    expect(parseScript).toHaveBeenCalledTimes(1);
    analyzeCharacterProfile(def("a"), { "once.rpy": 'label a:\n    a "changed"\n' }, []);
    expect(parseScript).toHaveBeenCalledTimes(2);
  });
});
