import { describe, expect, it } from "vitest";
import { blockInsertPosition, blockKindError, focusLineAfterDelete, planDuplicate } from "./blockInsert";
import { collectLabelNames } from "./insertPosition";
import { applyEditPatch, parseScript } from "./renpyParser";

const src = [
  "label start:", // 1
  '    "a"', // 2
  "    if flag:", // 3
  '        "yes"', // 4
  "    else:", // 5
  '        "no"', // 6
  "    menu pick:", // 7
  '        "A":', // 8
  "            jump start", // 9
  "", // 10
  "label .part:", // 11
  '    "b"', // 12
  "", // 13
  "label other:", // 14
  "    return", // 15
  "",
].join("\n");

const blockAt = (line: number, text = src) => parseScript(text).find((b) => b.start_line === line)!;
const duplicate = (line: number, text = src) => {
  const plan = planDuplicate(text, blockAt(line, text), collectLabelNames({ "a.rpy": text }));
  if (!plan) return null;
  const out = applyEditPatch(text, { op: "insert_after", after_line: plan.afterLine, text: plan.text }).split("\n");
  return { plan, out };
};

describe("blockInsertPosition", () => {
  it("goes inside label and if bodies but after a whole menu row", () => {
    expect(blockInsertPosition(src, blockAt(1), 1)).toEqual({ afterLine: 1, indent: 4 });
    expect(blockInsertPosition(src, blockAt(3), 1)).toEqual({ afterLine: 3, indent: 8 });
    expect(blockInsertPosition(src, blockAt(7), 1)).toEqual({ afterLine: 9, indent: 4 });
  });

  it("uses the cursor without a selection and rejects lines outside labels", () => {
    expect(blockInsertPosition(src, undefined, 4)).toEqual({ afterLine: 4, indent: 8 });
    expect(blockInsertPosition("define x = 1\n", undefined, 1)).toBeNull();
  });
});

describe("planDuplicate", () => {
  it("copies an if header together with its body", () => {
    expect(duplicate(3)!.out.slice(2, 7)).toEqual([
      "    if flag:",
      '        "yes"',
      "    if flag:",
      '        "yes"',
      "    else:",
    ]);
  });

  it("never repeats nested menu names or from clauses", () => {
    const text = [
      "label a:", // 1
      '    call sub(1, " from x") from _call_sub  # from _call_sub', // 2
      '    call sub("""b', // 3
      '    c""") from _call_sub_1', // 4
      "    menu outer:", // 5
      '        "A":', // 6
      "            menu inner:", // 7
      '                "B":', // 8
      "                    pass", // 9
      "",
    ].join("\n");
    const label = duplicate(1, text)!.plan.text;
    expect(label).toContain('    call sub(1, " from x")  # from _call_sub\n    call sub("""b\n    c""")\n');
    expect(label).toContain("menu outer_2:");
    expect(label).toContain("menu inner_2:");
    expect(duplicate(5, text)!.plan.text).toContain("menu inner_2:");
    expect(duplicate(2, text)!.plan.text).toBe('    call sub(1, " from x")  # from _call_sub');
  });

  it("refuses else rows", () => {
    expect(duplicate(5)).toBeNull();
  });

  it("copies a label with its body and local labels under a free name", () => {
    const { plan, out } = duplicate(1)!;
    expect(plan.afterLine).toBe(12);
    expect(out[plan.focusLine - 1]).toBe("label start_2:");
    expect(out.filter((l) => l.startsWith("label"))).toEqual([
      "label start:",
      "label .part:",
      "label start_2:",
      "label .part:",
      "label other:",
    ]);
    expect(out.filter((l) => l.includes("menu"))).toEqual(["    menu pick:", "    menu pick_2:"]);
  });

  it("renames a duplicated named menu and local label", () => {
    expect(duplicate(7)!.out[9]).toBe("    menu pick_2:");
    expect(duplicate(11)!.plan.text).toBe('\nlabel .part_2:\n    "b"');
  });
});

describe("focusLineAfterDelete", () => {
  it("lands on the block now at that position, not the blank line before it", () => {
    const text = 'label start:\n    "a"\n\n    "b"\n    "c"\n';
    expect(focusLineAfterDelete(text, 4, 4, 2)).toBe(4);
    expect(focusLineAfterDelete(text, 5, 5, 3)).toBe(4);
    expect(focusLineAfterDelete("label x:\n", 1, 1, 0)).toBe(1);
  });
});

describe("blockKindError", () => {
  it("explains unusable names and accepts Ren'Py targets", () => {
    expect(blockKindError({ type: "label", name: "my scene" })).toContain("라벨 이름");
    expect(blockKindError({ type: "jump", target: "two words" })).toContain("jump");
    expect(blockKindError({ type: "label", name: "장면_1" })).toBeNull();
    expect(blockKindError({ type: "jump", target: "expression next_label" })).toBeNull();
    expect(blockKindError({ type: "call", target: ".local" })).toBeNull();
  });
});
