import { describe, expect, it } from "vitest";
import { collectLabelNames, computeInsertPosition, reindentSnippet, uniqueLabelName } from "./insertPosition";

const src = [
  "define e = Character('E')", // 1
  "init python:", // 2
  "    x = 1", // 3
  "", // 4
  "label start(day=1):  # 시작", // 5
  "    # 메모", // 6
  '    e "a"', // 7
  "    if flag:  # 조건", // 8
  '        e "b"', // 9
  "    else:", // 10
  '        e "c"', // 11
  "    # 뒤", // 12
  "    menu choose:", // 13
  '        "골라요"', // 14
  '        "A" if flag:', // 15
  "            jump a", // 16
  "", // 17
  '        "B":', // 18
  "            pass", // 19
  "    show eileen at left:", // 20
  "        linear 1.0 xpos 0.5", // 21
  "    python:", // 22
  "        y = 2", // 23
  '    e """', // 24
  "긴 글", // 25
  '    """', // 26
  "    return", // 27
  "", // 28
  "screen hud():", // 29
  '    text "hi"', // 30
].join("\n");

const at = (line: number, text = src) => {
  const p = computeInsertPosition(text, line);
  return p && [p.afterLine, p.indent];
};

describe("computeInsertPosition", () => {
  it("goes inside label, if/else and choice bodies from their header line", () => {
    expect(at(5)).toEqual([5, 4]);
    expect(at(8)).toEqual([8, 8]);
    expect(at(10)).toEqual([10, 8]);
    expect(at(15)).toEqual([15, 12]);
    expect(at(18)).toEqual([18, 12]);
  });

  it("uses the line's own indent inside bodies", () => {
    expect(at(7)).toEqual([7, 4]);
    expect(at(9)).toEqual([9, 8]);
    expect(at(16)).toEqual([16, 12]);
    expect(at(27)).toEqual([27, 4]);
  });

  it("leaves menus, python and ATL blocks through their end", () => {
    expect(at(13)).toEqual([19, 4]);
    expect(at(14)).toEqual([19, 4]);
    expect(computeInsertPosition(src, 14)?.note).toContain("메뉴");
    for (const line of [20, 21]) expect(at(line)).toEqual([21, 4]);
    for (const line of [22, 23]) expect(at(line)).toEqual([23, 4]);
  });

  it("goes after a multi-line string", () => {
    for (const line of [24, 25, 26]) expect(at(line)).toEqual([26, 4]);
  });

  it("places blank and comment lines in the block before them", () => {
    expect(at(6)).toEqual([6, 4]);
    expect(at(12)).toEqual([12, 4]);
    expect(at(17)).toEqual([17, 12]);
    expect(at(28)).toEqual([28, 4]);
    // A comment between an if body and its else must not split the pair.
    const chain = 'label a:\n    if x:\n        "1"\n    # c\n    else:\n        "2"\n    "3"\n';
    expect(at(4, chain)).toEqual([6, 4]);
  });

  it("returns null where no story statement can go", () => {
    for (const line of [1, 2, 3, 4, 29, 30]) expect(at(line)).toBeNull();
    expect(at(1, "")).toBeNull();
    expect(at(1, "\n\n")).toBeNull();
    expect(at(2, "init:\n    define x = 1\nlabel a:\n    pass\n")).toBeNull();
  });

  it("follows an existing 2-space body, empty labels, CRLF and out-of-range lines", () => {
    expect(at(1, "label a:\r\n  pass\r\n")).toEqual([1, 2]);
    expect(at(1, "label a:")).toEqual([1, 4]);
    expect(at(99, "label a:\n    pass\n")).toEqual([2, 4]);
    // Unindented story lines after a label are legal in Ren'Py.
    expect(at(2, "label a:\nscene bg\n")).toEqual([2, 0]);
  });

  it("is not thrown off by a quote that is never closed", () => {
    expect(at(2, 'label a:\n    e "typing\n    jump b\n')).toEqual([2, 4]);
  });
});

describe("snippet and label helpers", () => {
  it("re-indents a snippet relative to its outermost line", () => {
    expect(reindentSnippet('    if x:\n        "a"\n\n    "b"', 8)).toBe('        if x:\n            "a"\n\n        "b"');
    expect(reindentSnippet("define x = 1\n", 0)).toBe("define x = 1\n");
  });

  it("finds a free label name", () => {
    expect(uniqueLabelName("new_scene", [])).toBe("new_scene");
    expect(uniqueLabelName("new_scene", new Set(["new_scene", "new_scene_2"]))).toBe("new_scene_3");
  });

  it("collects labels, local labels and named menus but not screen widgets", () => {
    const names = collectLabelNames({
      "a.rpy": 'label start:\n    pass\nlabel .inner:\n    menu pick:\n        "x":\n            pass\n',
      "b.rpy": "screen s():\n    label title:\n        pass\n",
    });
    expect([...names].sort()).toEqual([".inner", "pick", "start", "start.inner"]);
  });
});
