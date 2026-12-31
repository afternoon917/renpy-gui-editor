import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditorStore } from "../store/editorStore";
import {
  characterColorSource,
  characterNameError,
  collectDefinedNames,
  mergeFileCharacters,
} from "./characterForm";
import { fitOutputSize, imageDefaults, imageValid } from "./imageEdit";
import { findImageUsages } from "./imageUsage";
import { CANNOT_INSERT_MESSAGE, insertKindAtCursor } from "./insertAtCursor";
import type { ImageAsset } from "./types";

const image = (spec: string, rel_path: string): ImageAsset => ({
  tag: spec.split(" ")[0],
  attrs: spec.split(" ").slice(1),
  spec,
  rel_path,
  abs_path: `/p/game/${rel_path}`,
  is_gui: false,
  explicit_def: false,
});

describe("findImageUsages", () => {
  const happy = image("eileen happy", "images/eileen happy.png");
  const images = [happy, image("eileen happy2", "images/eileen happy2.png"), image("a", "images/a.png")];
  const lines = (src: string[], target = happy) =>
    findImageUsages({ "script.rpy": src.join("\n") }, target, images).map((u) => u.line);

  it("matches image names by token, not by substring", () => {
    expect(
      lines([
        "label start:",
        "    show eileen happy at left with dissolve",
        "    show eileen happy2",
        '    e "eileen happy is here"',
        "    # show eileen happy",
        "    scene eileen happy:",
        "        zoom 2.0",
        "    show happy",
        "    hide eileen",
        "    show screen eileen happy",
      ]),
    ).toEqual([2, 6]);
    expect(lines(["label start:", "    scene bg park", "    scene a with fade"], images[2])).toEqual([3]);
  });

  it("finds path strings and skips translations", () => {
    const edited = image("sylvie edit", "images/sylvie_edit.png");
    const src = 'label start:\n    show expression "images/sylvie_edit.png"\n';
    expect(findImageUsages({ "script.rpy": src, "tl/ko/script.rpy": src }, edited)).toEqual([
      { file: "script.rpy", line: 2, text: 'show expression "images/sylvie_edit.png"' },
    ]);
  });

  it("counts a shortened name only for the image it resolves to", () => {
    const src = ["label start:", "    show eileen"];
    expect(lines(src)).toEqual([2]);
    expect(lines(src, images[1])).toEqual([]);
  });
});

describe("character form", () => {
  it("rejects invalid, reserved and duplicate names", () => {
    const used = collectDefinedNames({
      "a.rpy": 'define e = Character("E")\ndefault 유진 = 1\ndefine -1 z = 2\n',
      "tl/ko/a.rpy": "define t = 1\n",
    });
    expect([...used]).toEqual(["e", "유진", "z"]);
    for (const bad of ["", "my hero", "1st", "a-b", "a..b", "class", "menu", "gui", "e", "유진", "x.class"]) {
      expect(characterNameError(bad, used), bad).not.toBeNull();
    }
    for (const good of ["s", "민수", "mc.name", "t", "_x1"]) expect(characterNameError(good, used), good).toBeNull();
  });

  it("reads the colour argument as written", () => {
    expect(characterColorSource('define e = Character("A, color=b", color=gui.accent_color, image="e")')).toBe(
      "gui.accent_color",
    );
    expect(characterColorSource('define e = Character(_("E"), color=pick(1, "a"))')).toBe('pick(1, "a")');
    expect(characterColorSource('define e = Character("E", who_color="#fff")')).toBeNull();
  });

  it("replaces one file's characters with the buffer's", () => {
    const ch = (var_name: string, file: string, line: number) => ({
      var_name, file, line, display_name: var_name, color: null, image_tag: null,
    });
    const merged = mergeFileCharacters([ch("a", "a.rpy", 1), ch("b", "b.rpy", 1)], "a.rpy", [ch("n", "a.rpy", 1), ch("a", "a.rpy", 2)]);
    expect(merged.map((c) => c.var_name)).toEqual(["n", "a", "b"]);
  });
});

describe("fitOutputSize", () => {
  it("shrinks only sources above the output limit and keeps the ratio", () => {
    expect(fitOutputSize(1920, 1080)).toEqual({ width: 1920, height: 1080 });
    for (const [w, h] of [[6000, 4000], [20000, 100], [9000, 9000], [100000, 1]]) {
      const size = fitOutputSize(w, h);
      expect(imageValid({ ...imageDefaults(w, h), ...size })).toBe(true);
    }
    const { width, height } = fitOutputSize(6000, 4000);
    expect(width / height).toBeCloseTo(1.5, 2);
  });
});

describe("insertKindAtCursor", () => {
  const source = 'label start:\n    "a"\n    menu:\n        "x":\n            "b"\n    "c"\n';
  const scene = { type: "scene", image_spec: "bg a", transition: null } as const;
  const at = (content: string, cursorLine: number, activeFile: string | null = "script.rpy") =>
    useEditorStore.setState({ activeFile, content, savedContent: content, cursorLine });

  beforeEach(() => {
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    useEditorStore.setState({
      projectIndex: {
        name: "P", root_path: "/p", game_path: "/p/game",
        scripts: [], images: [], audio: [], characters: [], asset_folders: [],
      },
      encodingWarning: null,
      activeWorkspace: "editor",
    });
  });
  afterEach(() => {
    useEditorStore.setState({ dirty: false, activeFile: null, projectIndex: null });
    vi.unstubAllGlobals();
  });

  it("indents into the label body and never splits a menu", async () => {
    at(source, 1);
    expect((await insertKindAtCursor(scene)).ok).toBe(true);
    expect(useEditorStore.getState().content.split("\n").slice(0, 3)).toEqual(["label start:", "    scene bg a", '    "a"']);
    at(source, 3);
    const res = await insertKindAtCursor(scene);
    expect(res.ok).toBe(true);
    expect(useEditorStore.getState().content.split("\n").slice(4, 7)).toEqual(['            "b"', "    scene bg a", '    "c"']);
    expect(useEditorStore.getState().statusMessage).toContain(res.message);
  });

  it("changes nothing and explains when no story statement fits", async () => {
    const top = 'define e = Character("E")\n';
    at(top, 1);
    expect(await insertKindAtCursor(scene)).toEqual({ ok: false, message: CANNOT_INSERT_MESSAGE });
    expect(useEditorStore.getState()).toMatchObject({ content: top, statusMessage: CANNOT_INSERT_MESSAGE });
  });
});
