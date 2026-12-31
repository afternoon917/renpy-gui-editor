import { describe, expect, it } from "vitest";
import {
  computeBlockEditRange,
  countLines,
  mapLineAfterToBefore,
} from "./blockMotion";
import { applyEditPatch, moveResultLine } from "./renpyParser";
import type { BlockEditPatch } from "./types";

function getLines(text: string): string[] {
  if (!text) return [];
  const endsWithNewline = text.endsWith("\n");
  const arr = text.split("\n");
  if (endsWithNewline) arr.pop();
  return arr;
}

function assertMappingMatches(before: string, after: string, patch: BlockEditPatch, ignoreIndent = false) {
  const edit = computeBlockEditRange(before, after, patch);
  const oldLines = getLines(before);
  const newLines = getLines(after);
  for (let i = 1; i <= newLines.length; i++) {
    const mapped = mapLineAfterToBefore(i, { op: patch.op, ...edit });
    if (mapped !== null) {
      const norm = (line: string) => (ignoreIndent ? line.trim() : line);
      expect(norm(newLines[i - 1]), `line ${i} mapped to ${mapped}`).toBe(norm(oldLines[mapped - 1]));
    }
  }
  return edit;
}

describe("blockMotion", () => {
  const sample = [
    "label start:",
    "    scene bg room",
    "    show eileen happy",
    "    e \"L4\"",
    "",
    "    menu:",
    "        \"A\":",
    "            jump a",
    "        \"B\":",
    "            jump b",
    "    e \"L11\"",
    "    return",
    "",
  ].join("\n");

  it("counts lines consistently with splitLinesPreserve", () => {
    expect(countLines("")).toBe(0);
    expect(countLines("a")).toBe(1);
    expect(countLines("a\n")).toBe(1);
    expect(countLines("a\nb\n")).toBe(2);
    expect(countLines("a\r\nb\r\n")).toBe(2);
    expect(countLines(sample)).toBe(12);
  });

  it("computes single-line and multi-line insert ranges", () => {
    const p1: BlockEditPatch = { op: "insert_after", after_line: 3, text: '    e "NEW"' };
    const a1 = applyEditPatch(sample, p1);
    const r1 = assertMappingMatches(sample, a1, p1);
    expect(r1.added).toEqual([4, 4]);
    expect(r1.arrivalRange).toEqual([4, 4]);

    const pMulti: BlockEditPatch = {
      op: "insert_after",
      after_line: 1,
      text: "    # comment\n    show eileen\n    e \"hi\"\n",
    };
    const aMulti = applyEditPatch(sample, pMulti);
    const rMulti = assertMappingMatches(sample, aMulti, pMulti);
    expect(rMulti.added).toEqual([2, 4]);
    expect(rMulti.arrivalRange).toEqual([2, 4]);
  });

  it("computes delete ranges and maps shifted lines", () => {
    const patch: BlockEditPatch = { op: "delete", start_line: 6, end_line: 10 };
    const after = applyEditPatch(sample, patch);
    const res = assertMappingMatches(sample, after, patch);
    expect(res.removed).toEqual([6, 10]);
    expect(res.arrivalRange).toBeNull();
  });

  it("computes move down/up for 1-line and 5-line blocks with blank lines", () => {
    // Move 1-line block (L4) down past 5-line menu (L6..L10)
    const down1: BlockEditPatch = { op: "move", src_start: 4, src_end: 4, target_after_line: 10 };
    const afterDown1 = applyEditPatch(sample, down1);
    expect(moveResultLine(sample, 4, 4, 10)).toBe(10);
    const rDown1 = assertMappingMatches(sample, afterDown1, down1);
    expect(rDown1.moved).toEqual({ fromStart: 4, fromEnd: 4, toStart: 10, toEnd: 10 });
    expect(rDown1.arrivalRange).toEqual([10, 10]);
    expect(getLines(afterDown1)[9]).toBe('    e "L4"');

    // Move 5-line menu (L6..L10) up before L2
    const up5: BlockEditPatch = { op: "move", src_start: 6, src_end: 10, target_after_line: 1 };
    const afterUp5 = applyEditPatch(sample, up5);
    expect(moveResultLine(sample, 6, 10, 1)).toBe(2);
    const rUp5 = assertMappingMatches(sample, afterUp5, up5);
    expect(rUp5.moved).toEqual({ fromStart: 6, fromEnd: 10, toStart: 2, toEnd: 6 });
    expect(rUp5.arrivalRange).toEqual([2, 6]);
    expect(getLines(afterUp5)[1]).toBe("    menu:");

    // Move 5-line menu (L6..L10) down past L11
    const down5: BlockEditPatch = { op: "move", src_start: 6, src_end: 10, target_after_line: 11 };
    const afterDown5 = applyEditPatch(sample, down5);
    expect(moveResultLine(sample, 6, 10, 11)).toBe(7);
    const rDown5 = assertMappingMatches(sample, afterDown5, down5);
    expect(rDown5.moved).toEqual({ fromStart: 6, fromEnd: 10, toStart: 7, toEnd: 11 });
    expect(getLines(afterDown5)[6]).toBe("    menu:");

    // No-op move into self
    const noop: BlockEditPatch = { op: "move", src_start: 6, src_end: 10, target_after_line: 8 };
    const afterNoop = applyEditPatch(sample, noop);
    const rNoop = assertMappingMatches(sample, afterNoop, noop);
    expect(rNoop.moved).toBeNull();
    expect(rNoop.arrivalRange).toBeNull();
  });

  it("computes replace ranges for growing, shrinking, and same-length replacements", () => {
    const same: BlockEditPatch = { op: "replace", start_line: 4, end_line: 4, replacement: '    e "L4 EDIT"' };
    const rSame = assertMappingMatches(sample, applyEditPatch(sample, same), same);
    expect(rSame.removed).toEqual([4, 4]);
    expect(rSame.added).toEqual([4, 4]);

    const grow: BlockEditPatch = {
      op: "replace",
      start_line: 4,
      end_line: 4,
      replacement: '    e "A"\n    e "B"\n    e "C"',
    };
    const rGrow = assertMappingMatches(sample, applyEditPatch(sample, grow), grow);
    expect(rGrow.removed).toEqual([4, 4]);
    expect(rGrow.added).toEqual([4, 6]);

    const shrink: BlockEditPatch = { op: "replace", start_line: 6, end_line: 10, replacement: "    pass" };
    const rShrink = assertMappingMatches(sample, applyEditPatch(sample, shrink), shrink);
    expect(rShrink.removed).toEqual([6, 10]);
    expect(rShrink.added).toEqual([6, 6]);
  });

  it("covers the body carried along and the pass line left behind", () => {
    const src = [
      "label start:",
      "    if ready:",
      '        e "only"',
      '    e "tail"',
      "    while waiting:",
      '        e "a"',
      '        e "b"',
      "    return",
      "",
    ].join("\n");
    const check = (patch: BlockEditPatch) => assertMappingMatches(src, applyEditPatch(src, patch), patch, true);

    const emptied = check({ op: "delete", start_line: 3, end_line: 3 });
    expect(emptied).toMatchObject({ removed: [3, 3], added: [3, 3] });

    const header = check({ op: "delete", start_line: 5, end_line: 5 });
    expect(header).toMatchObject({ removed: [5, 7], added: null });

    const carried = check({ op: "move", src_start: 5, src_end: 5, target_after_line: 1 });
    expect(carried.moved).toEqual({ fromStart: 5, fromEnd: 7, toStart: 2, toEnd: 4 });

    const down = check({ op: "move", src_start: 3, src_end: 3, target_after_line: 8 });
    expect(down.added).toEqual([3, 3]);
    expect(down.moved).toEqual({ fromStart: 3, fromEnd: 3, toStart: 9, toEnd: 9 });

    const up = check({ op: "move", src_start: 3, src_end: 3, target_after_line: 1 });
    expect(up.added).toEqual([4, 4]);
    expect(up.moved?.toStart).toBe(2);
  });

  it("follows an insert that is pushed past a multi-line statement", () => {
    const src = ["label start:", '    e "one', '    two"', "    return", ""].join("\n");
    const patch: BlockEditPatch = {
      op: "insert_kind_after",
      after_line: 2,
      indent: 4,
      kind: { type: "jump", target: "start" },
    };
    const res = assertMappingMatches(src, applyEditPatch(src, patch), patch);
    expect(res.added).toEqual([4, 4]);
  });
});
