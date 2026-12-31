import { describe, expect, it } from "vitest";
import { personalDesign } from "./guiLibrary";
import {
  BUILTIN_GUI_PRESETS,
  cloneGuiSpec,
  compileGuiDefines,
  exportThemePackJson,
  getEffectiveSlotBorders,
  getGuiPreset,
  GUI_SLOT_META,
  hydrateGuiSpecFromRpy,
  isSafeGuiImageUrl,
  LEGACY_GUI_PRESETS,
  matchGuiSlotByFileName,
  normalizeCssColor,
  parseGuiCss,
  parseThemePackJson,
  scaleGuiSpec,
  serializeGuiCss,
  switchGuiPreset,
} from "./guiDesign";
import type { GuiThemeSpec } from "./types";

const PRESETS = [...BUILTIN_GUI_PRESETS, ...LEGACY_GUI_PRESETS];
const FULL_HD = { width: 1920, height: 1080 };
const defineMap = (spec: GuiThemeSpec) => Object.fromEntries(compileGuiDefines(spec).map((d) => [d.key, d.rhs]));

describe("gui.rpy 값 쓰기", () => {
  it("색은 hex만, 글꼴은 이스케이프한 문자열로 쓴다", () => {
    const spec = getGuiPreset("letter");
    spec.typography.textFont = 'C:\\Fonts\\new "A".ttf\n';
    spec.palette.accent = "white";
    spec.palette.hover = "rgba(255, 0, 0, 0.5)";
    spec.palette.text = "#12' + x + '";
    const d = defineMap(spec);
    expect(d["gui.text_font"]).toBe('"C:\\\\Fonts\\\\new \\"A\\".ttf\\n"');
    expect(d["gui.accent_color"]).toBe("'#ffffff'");
    expect(d["gui.hover_color"]).toBe("'#ff000080'");
    expect(d["gui.text_color"]).toMatch(/^'#[0-9a-f]{6}'$/);
    const back = hydrateGuiSpecFromRpy(`define gui.text_font = ${d["gui.text_font"]}`);
    expect(back.typography.textFont).toBe(spec.typography.textFont);
  });
});

describe("gui.rpy 읽고 다시 쓰기", () => {
  // 프리셋이 만드는 모든 키를 프리셋과 다른 값으로 바꾼 파일
  const perturbed = compileGuiDefines(getGuiPreset("renpy-default")).map(({ key, rhs }, i) => {
    if (key.endsWith("_color")) return { key, rhs: `'#1234${(16 + i).toString(16)}'` };
    if (key.endsWith("_font")) return { key, rhs: `"fonts/f#${i}.ttf"` };
    if (rhs.startsWith("Borders")) return { key, rhs: `Borders(${i}, ${i + 1}, ${i + 2}, ${i + 3})` };
    if (key === "gui.textbox_yalign") return { key, rhs: "0.25" };
    if (key.endsWith("_xalign")) return { key, rhs: rhs === "1.0" ? "0.5" : "1.0" };
    if (key === "gui.dialogue_width") return { key, rhs: "701" };
    return { key, rhs: String(Number(rhs) + 3) };
  });
  const rpy = (rows: { key: string; rhs: string }[]) =>
    `init python:\n    gui.init(1280, 720)\n${rows.map((d) => `define ${d.key} = ${d.rhs}  # 메모 "따옴표`).join("\r\n")}\n`;

  it("바꾸지 않고 적용하면 모든 키가 그대로다", () => {
    expect(perturbed).toHaveLength(46);
    const spec = hydrateGuiSpecFromRpy(rpy(perturbed));
    expect(compileGuiDefines(spec)).toEqual(perturbed);
    // 저장본과 CSS 편집을 거쳐도 유지
    expect(compileGuiDefines(cloneGuiSpec(spec))).toEqual(perturbed);
    expect(compileGuiDefines(parseGuiCss(`${serializeGuiCss(spec)}/* 메모 */`, spec).spec)).toEqual(perturbed);
  });

  it("Borders를 뺀 값은 시안 자체에도 반영된다", () => {
    const spec = hydrateGuiSpecFromRpy(rpy(perturbed));
    delete spec.sourceDefines;
    const own = defineMap(spec);
    for (const { key, rhs } of perturbed) {
      if (rhs.startsWith("Borders")) continue;
      if (/^[\d.-]+$/.test(rhs)) expect(Number(own[key]), key).toBe(Number(rhs));
      else expect(own[key], key).toBe(rhs);
    }
  });

  it("한 번에 한 키만 다른 파일도 그 값을 유지한다", () => {
    for (const row of perturbed) {
      const kept = defineMap(hydrateGuiSpecFromRpy(rpy([row])))[row.key];
      expect(kept, row.key).toBe(row.rhs);
    }
  });

  it("바꾼 값만 새로 쓰고, 분할선은 관련 모양을 바꾸기 전까지 원래 값을 보여 준다", () => {
    const spec = hydrateGuiSpecFromRpy(rpy(perturbed));
    const row = perturbed.find((d) => d.key === "gui.frame_borders")!;
    expect(`Borders(${getEffectiveSlotBorders(spec, "frame").join(", ")})`).toBe(row.rhs);
    spec.typography.textSize = 40;
    spec.frame.borderRadius = 60;
    const next = defineMap(spec);
    const changed = perturbed.filter((d) => next[d.key] !== d.rhs).map((d) => d.key);
    expect(changed).toEqual(
      expect.arrayContaining(["gui.text_size", "gui.frame_borders", "gui.confirm_frame_borders", "gui.slot_button_borders"]),
    );
    expect(changed).toHaveLength(4);
  });

  it("다른 변수를 가리키는 식은 값을 따라 읽고, 대상이 바뀌기 전까지 남긴다", () => {
    const spec = hydrateGuiSpecFromRpy(
      "define gui.accent_color = '#cc6600'\ndefine gui.quick_button_text_selected_color = gui.accent_color\ndefine gui.text_size = gui.scale(30)\n",
    );
    expect(spec.quickMenu.selectedColor).toBe("#cc6600");
    expect(defineMap(spec)["gui.quick_button_text_selected_color"]).toBe("gui.accent_color");
    expect(defineMap(spec)).not.toHaveProperty("gui.text_size");
    spec.palette.accent = "#00ff00";
    expect(defineMap(spec)["gui.quick_button_text_selected_color"]).toBe("'#cc6600'");
    spec.typography.textSize = 31;
    expect(defineMap(spec)["gui.text_size"]).toBe("31");
  });

  it("프리셋으로 바꾸거나 파일로 내보내면 원래 gui.rpy 값을 가져가지 않는다", () => {
    const spec = hydrateGuiSpecFromRpy(rpy(perturbed));
    expect(switchGuiPreset(spec, "tide").sourceDefines).toBeUndefined();
    expect(exportThemePackJson(spec, "")).not.toContain("sourceDefines");
    expect(personalDesign({ name: "a", updated: 0, spec, css: "" }, spec).sourceDefines).toBeUndefined();
  });
});

describe("해상도 환산", () => {
  it("같은 해상도에서는 아무것도 바꾸지 않는다", () => {
    for (const p of PRESETS) {
      expect(scaleGuiSpec(p, p.resolution)).toEqual(p);
      const hd = scaleGuiSpec(p, FULL_HD);
      expect(scaleGuiSpec(hd, FULL_HD)).toEqual(hd);
    }
  });

  it("프리셋·테마 파일·내 프리셋이 같은 비율로 한 번만 커진다", () => {
    const current = switchGuiPreset(getGuiPreset("letter"), "renpy-default");
    current.resolution = { ...FULL_HD };
    const next = switchGuiPreset(current, "renpy-default");
    expect(next.resolution).toEqual(FULL_HD);
    const d = defineMap(next);
    expect(d["gui.text_size"]).toBe("33");
    expect(d["gui.textbox_height"]).toBe("278");
    expect(d["gui.choice_button_width"]).toBe("1185");
    expect(d["gui.dialogue_width"]).toBe("1116");
    expect(d["gui.notify_ypos"]).toBe("68");
    expect(switchGuiPreset(next, "renpy-default")).toEqual(next);
    expect(personalDesign({ name: "a", updated: 0, spec: getGuiPreset("renpy-default"), css: "" }, next)).toEqual(next);
  });

  it("생성 이미지 크기와 분할선이 함께 커지고 사용자 이미지의 분할선은 유지된다", () => {
    const spec = getGuiPreset("letter");
    spec.slotOverrides = {
      frame: { mode: "image", borders: [10, 11, 12, 13] },
      notify: { mode: "css", borders: [10, 12, 14, 16] },
    };
    const hd = scaleGuiSpec(spec, FULL_HD);
    const size = (s: GuiThemeSpec, id: string) => GUI_SLOT_META.find((m) => m.id === id)!.getDefaultSize(s);
    expect(size(spec, "slot_idle")).toEqual({ width: 276, height: 206 });
    expect(size(hd, "slot_idle")).toEqual({ width: 414, height: 309 });
    expect(size(hd, "choice_idle").height).toBe(78);
    expect(getEffectiveSlotBorders(hd, "frame")).toEqual([10, 11, 12, 13]);
    expect(getEffectiveSlotBorders(hd, "notify")).toEqual([15, 18, 21, 24]);
    expect(getEffectiveSlotBorders(hd, "slot_idle")[0]).toBe(21);
  });
});

describe("세로 화면", () => {
  const PORTRAIT = { width: 720, height: 1280 };

  it("좁은 폭에 맞춰 글자와 여백을 줄여 한 줄 글자 수를 유지한다", () => {
    for (const p of PRESETS) {
      const perLine = (s: GuiThemeSpec) => {
        const d = defineMap(s);
        return Number(d["gui.dialogue_width"]) / Number(d["gui.text_size"]);
      };
      const tall = scaleGuiSpec(p, PORTRAIT);
      expect(perLine(tall) / perLine(p), p.presetId).toBeGreaterThan(0.9);
      expect(tall.namebox.xOffset).toBeLessThan(PORTRAIT.width / 2);
      const back = parseGuiCss(`${serializeGuiCss(tall)}\n/* 메모 */`, tall);
      expect(back.spec, p.presetId).toEqual(tall);
      // 다시 가로로 돌아오면 원래 크기다.
      expect(Math.abs(scaleGuiSpec(tall, p.resolution).typography.textSize - p.typography.textSize)).toBeLessThanOrEqual(1);
    }
  });
});

it("여러 줄로 쓴 Borders는 한 줄로 내보낸다", () => {
  const spec = hydrateGuiSpecFromRpy("define gui.frame_borders = Borders(\n    9, 8,\n    7, 6)\n");
  expect(defineMap(spec)["gui.frame_borders"]).not.toContain("\n");
});

it("앞에 공백을 붙인 원격 이미지 주소를 거부한다", () => {
  for (const url of [" //example.com/a.png", "\t//example.com/a.png", " /a.png", "gui/a.png "]) {
    expect(isSafeGuiImageUrl(url), JSON.stringify(url)).toBe(false);
  }
  expect(isSafeGuiImageUrl("gui/my frame.png")).toBe(true);
});

describe("GUI CSS 해석", () => {
  it("모든 프리셋이 주석만 더한 CSS 왕복에서 그대로다", () => {
    for (const p of PRESETS) {
      for (const spec of [getGuiPreset(p.presetId), scaleGuiSpec(p, FULL_HD), scaleGuiSpec(p, { width: 3840, height: 2160 })]) {
        const back = parseGuiCss(`${serializeGuiCss(spec)}\n/* 메모 */`, spec);
        expect(back.diagnostics).toEqual([]);
        expect(back.spec, `${p.presetId} ${spec.resolution.height}`).toEqual(spec);
      }
    }
  });

  it("색 이름·rgb()·!important를 hex로 바꾸고, 해석할 수 없으면 이전 값과 진단을 남긴다", () => {
    expect(normalizeCssColor("RebeccaPurple")).toBe("#663399");
    expect(normalizeCssColor("rgb(10 20 30 / 50%)")).toBe("#0a141e80");
    expect(normalizeCssColor("#12345")).toBeNull();
    expect(normalizeCssColor("constructor")).toBeNull();
    const base = getGuiPreset("letter");
    const { spec, diagnostics } = parseGuiCss(
      ":root{--gui-accent:rgb(10,20,30);--gui-hover:blurple;}\n.dialogue{color:white !important;}\n.textbox{background:nope;border-color:tomato;}",
      base,
    );
    expect(spec.palette.accent).toBe("#0a141e");
    expect(spec.palette.text).toBe("#ffffff");
    expect(spec.palette.hover).toBe(base.palette.hover);
    expect(spec.textbox.background).toEqual(base.textbox.background);
    expect(spec.textbox.borderColor).toBe("#ff6347");
    expect(diagnostics.map((d) => [d.severity, d.line, d.property])).toEqual([
      ["warning", 1, "--gui-hover"],
      ["warning", 3, "background"],
    ]);
  });

  it("테두리와 그림자를 끄더라도 색은 남는다", () => {
    const base = getGuiPreset("tide");
    const { spec } = parseGuiCss(".textbox{border:none;box-shadow:none;}", base);
    expect(spec.textbox).toMatchObject({ borderWidth: 0, borderStyle: "none", borderColor: base.textbox.borderColor });
    expect(spec.textbox.shadow).toEqual({ ...base.textbox.shadow, enabled: false });
  });

  it("단위 없는 0, blur 생략, 색 먼저 쓴 그림자를 읽는다", () => {
    const base = getGuiPreset("renpy-default");
    const shadow = (value: string) => {
      const r = parseGuiCss(`.textbox{box-shadow:${value};}`, base);
      return { shadow: r.spec.textbox.shadow, notes: r.diagnostics.length };
    };
    expect(shadow("0 8px 20px rgba(0,0,0,0.5)")).toEqual({ shadow: { enabled: true, x: 0, y: 8, blur: 20, color: "#00000080" }, notes: 0 });
    expect(shadow("2px 3px red")).toEqual({ shadow: { enabled: true, x: 2, y: 3, blur: 0, color: "#ff0000" }, notes: 0 });
    expect(shadow("#fff 1px 2px 3px 0")).toEqual({ shadow: { enabled: true, x: 1, y: 2, blur: 3, color: "#fff" }, notes: 0 });
    expect(shadow("1px 2px 3px 4px #fff")).toMatchObject({ shadow: { enabled: true, blur: 3 }, notes: 1 });
    for (const bad of ["inset 0 1px 2px #000", "1em 1em #000", "banana"]) {
      expect(shadow(bad)).toEqual({ shadow: base.textbox.shadow, notes: 1 });
    }
  });
});

describe("테마 파일 검사", () => {
  const pack = (spec: unknown) => parseThemePackJson(JSON.stringify({ spec, css: "" }));

  it("빠졌거나 형식이 틀린 값은 프리셋 값으로 채운다", () => {
    const loaded = pack({ version: 1, presetId: "tide", palette: { accent: 5, text: "x' + y" }, textbox: { height: "a", pattern: "zzz" }, resolution: {} })!;
    const base = getGuiPreset("tide");
    expect({ ...loaded.spec }).toEqual(base);
    expect(() => compileGuiDefines(loaded.spec)).not.toThrow();
    for (const bad of [null, 1, [], {}, { version: 2, palette: {}, textbox: {}, resolution: {} }, { version: 1, palette: [] }]) {
      expect(pack(bad)).toBeNull();
    }
    expect(parseThemePackJson("null")).toBeNull();
  });

  it("직접 정한 위치와 안전한 이미지 주소만 가져온다", () => {
    const spec = getGuiPreset("letter");
    spec.choice.x = 500;
    spec.slotOverrides.frame = { mode: "image", imageDataUrl: "https://example.com/a.png", borders: [1, 2, 3, 4] };
    spec.slotOverrides.notify = { mode: "image", imageDataUrl: "data:image/png;base64,AA==" };
    const { spec: out } = pack(spec)!;
    expect(out.choice.x).toBe(500);
    expect(out.slotOverrides.frame).toEqual({ mode: "image", borders: [1, 2, 3, 4] });
    expect(out.slotOverrides.notify).toEqual(spec.slotOverrides.notify);
    expect(["gui/frame.png", "data:image/svg+xml;charset=utf-8,%3Csvg"].every(isSafeGuiImageUrl)).toBe(true);
    expect(["//example.com/a.png", "/a.png", "../a.png", "data:text/html,x", "HTTP://x", ""].some(isSafeGuiImageUrl)).toBe(false);
  });
});

it("파일명의 상태 표시에 맞는 칸에 넣는다", () => {
  const cases: Record<string, string> = {
    "choice_hover_v2.png": "choice_hover",
    "save_slot_hover_2.png": "slot_hover",
    "choice-bg-hover.png": "choice_hover",
    "myChoiceHover.png": "choice_hover",
    "hover_choice.png": "choice_hover",
    "choice_idle_v2.png": "choice_idle",
    "my_save_slot.png": "slot_idle",
    "choice_selected.png": "choice_hover",
    "overlay_game_menu_v2.png": "game_menu_overlay",
  };
  for (const [name, slot] of Object.entries(cases)) expect(matchGuiSlotByFileName(name), name).toBe(slot);
});
