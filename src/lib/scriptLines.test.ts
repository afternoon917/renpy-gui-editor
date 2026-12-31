import { describe, expect, it } from "vitest";
import { buildFlowGraphFromFiles, evaluateSceneState, parseScript } from "./renpyParser";
import { resolveGraphLine, resolveLabelLine, shownDialogueLine } from "./scriptLines";
import type { ProjectIndex } from "./types";

const SAVED = `label start:
    "hello"
    jump end
label middle:
    menu:
        "go":
            jump end
label end:
    "bye"
    return
`;

describe("graph and label lines against an unsaved buffer", () => {
  const graph = buildFlowGraphFromFiles({ "script.rpy": SAVED });
  const edited = `# one\n# two\n${SAVED.replace('    "hello"\n', '    "hello"\n    "more"\n')}`;
  const blocks = parseScript(edited);
  const lineOf = (text: string, from = 0) => edited.split("\n").findIndex((l, i) => i >= from && l.includes(text)) + 1;

  it("finds labels by name instead of trusting the saved line", () => {
    for (const n of graph.nodes.filter((x) => !x.is_ending)) {
      expect(resolveGraphLine(graph, blocks, "script.rpy", n.line)).toBe(lineOf(`label ${n.label_name}:`));
      expect(resolveLabelLine(blocks, n.label_name, n.line)).toBe(lineOf(`label ${n.label_name}:`));
    }
  });

  it("finds the jump, menu choice and return behind each edge", () => {
    const name = (id: string) => graph.nodes.find((n) => n.id === id)!.label_name;
    const live = graph.edges.map((e) => [
      e.kind,
      resolveGraphLine(graph, blocks, "script.rpy", e.line, name(e.target)),
    ]);
    expect(live).toContainEqual(["jump", lineOf("jump end")]);
    expect(live).toContainEqual(["menu", lineOf('"go":')]);
    expect(live).toContainEqual(["return", lineOf("return")]);
  });

  it("keeps the saved line when the label is gone and picks the nearest duplicate", () => {
    expect(resolveLabelLine(blocks, "removed", 7)).toBe(7);
    const dup = parseScript("label a:\n    pass\nlabel a:\n    pass\n");
    expect(resolveLabelLine(dup, "a", 1)).toBe(1);
    expect(resolveLabelLine(dup, "a", 4)).toBe(3);
  });
});

describe("shownDialogueLine", () => {
  const src = `label start:
    "first"
    show girl
    play music "a.ogg"
    scene park
    "second"
    menu:
        "pick?"
        "one":
            pass
label next:
    show girl
`;
  const index = { images: [], characters: [] } as unknown as ProjectIndex;

  it("agrees with the previewed text on every line", () => {
    const blocks = parseScript(src);
    for (let line = 1; line <= src.split("\n").length; line++) {
      const shown = evaluateSceneState(index, src, line).dialogue_text;
      const at = shownDialogueLine(blocks, line);
      const kind = blocks.find((b) => b.start_line === at)?.kind;
      const text = kind?.type === "dialogue" ? kind.text : kind?.type === "menu" ? kind.caption : null;
      expect(text ?? null, `line ${line}`).toBe(shown);
    }
    expect(shownDialogueLine(blocks, 4)).toBe(2);
  });
});
