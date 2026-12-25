import { describe, expect, it } from "vitest";
import {
  applyEditPatch,
  buildFlowGraphFromFiles,
  deriveImageSpec,
  evaluateSceneState,
  parseScript,
} from "./renpyParser";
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

  it("derives automatic Ren'Py image tags from nested paths", () => {
    expect(deriveImageSpec("images/eileen/happy_01.png")).toEqual({
      spec: "eileen happy 01",
      tag: "eileen",
      attrs: ["happy", "01"],
    });
  });

  it("replays cumulative scene state including menu choices", () => {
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
        { rel_path: "images/bg classroom.png", abs_path: "/x/bg.png", spec: "bg classroom", tag: "bg", attrs: ["classroom"], explicit_def: false },
        { rel_path: "images/eileen happy.png", abs_path: "/x/e.png", spec: "eileen happy", tag: "eileen", attrs: ["happy"], explicit_def: false },
      ],
      audio: [],
      characters: [{ var_name: "e", display_name: "에일린", color: "#a5b4fc", image_tag: "eileen", file: "script.rpy", line: 1 }],
    };

    const stMenu = evaluateSceneState(idx, src, 6);
    expect(stMenu.background_spec).toBe("bg classroom");
    expect(stMenu.characters[0]?.tag).toBe("eileen");
    expect(stMenu.active_menu_choices).toHaveLength(1);
    expect(stMenu.active_menu_choices[0].jump_target).toBe("rooftop");
  });

  it("builds cross-file flow graph and detects broken jump targets", () => {
    const g = buildFlowGraphFromFiles({
      "script.rpy": "label start:\n    jump ch2\n    jump missing_lbl\n",
      "ch2.rpy": "label ch2:\n    return\n",
    });
    expect(g.nodes.some((n) => n.label_name === "start" && n.is_entry)).toBe(true);
    expect(g.nodes.some((n) => n.label_name === "missing_lbl" && n.missing)).toBe(true);
    expect(g.warnings.some((w) => w.kind === "broken_jump")).toBe(true);
  });
});
