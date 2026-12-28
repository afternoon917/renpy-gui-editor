import { expect, it } from "vitest";
import { renderWav } from "./assetEdit";

const buffer = {
  sampleRate: 4,
  length: 8,
  numberOfChannels: 2,
  getChannelData: (index: number) => Float32Array.from([0, 0, 1, 1, 1, 1, 1, 0], (x) => (index ? -x : x)),
} as AudioBuffer;
const settings = { start: 0.5, end: 1.75, gain: 50, fadeIn: 0.5, fadeOut: 0.5 };

it("trims, fades and interleaves stereo samples at the requested gain", async () => {
  const data = new DataView(await renderWav(buffer, settings).arrayBuffer());
  expect(data.getUint32(40, true)).toBe(20);
  expect(Array.from({ length: 10 }, (_, i) => data.getInt16(44 + i * 2, true))).toEqual([
    0, 0, 8192, -8192, 16384, -16383, 8192, -8192, 0, 0,
  ]);
});

it("rejects empty and invalid ranges", () => {
  for (const end of [0.4, 0.5, 5]) expect(() => renderWav(buffer, { ...settings, end })).toThrow();
});

import {
  audioDefaults,
  audioPath,
  audioValid,
  bakedRegion,
  joinLoop,
  nearestZero,
  seamWarnings,
  trimSilence,
} from "./assetEdit";
import { evaluateSceneState, formatBlock, parseScript, resolveImageAsset } from "./renpyParser";
import { effect, imageDefaults, imageValid, processPixels } from "./imageEdit";

it("keeps intro and repeat points distinct when inserting originals or baked copies", () => {
  const e = { ...audioDefaults(8, "BGM"), mode: "intro" as const, start: 1.25, end: 6 };
  expect(audioPath("audio/a b.ogg", e, 8)).toBe("<to 6 loop 1.25>audio/a b.ogg");
  expect(audioPath("copy.wav", bakedRegion(e, 1.45, 6), 6)).toBe("<loop 1.45>copy.wav");
  expect(audioPath("a.wav", { ...e, mode: "region" }, 8)).toBe("<from 1.25 to 6>a.wav");
  expect(audioValid({ ...e, cross: 3 }, 8)).toBe(false);
  expect(audioValid({ ...e, start: 7 }, 8)).toBe(false);
  expect(audioValid({ ...e, start: 0, end: 8, mode: "region", speed: 2, cross: 3 }, 8)).toBe(false);
  expect(audioValid({ ...e, start: 0, end: 8, mode: "region", speed: 2, cross: 2 }, 8)).toBe(true);
});
it("round trips Ren'Py audio specs through the web parser", () => {
  for (const text of [
    'play music "<to 6 loop 1.25>audio/a b.ogg" loop',
    'play sound "<from 0.1 to 2>audio/test.wav" noloop',
  ]) {
    const block = parseScript(text)[0];
    expect(block.kind.type).toBe("audio");
    expect(formatBlock(block.kind, 0)).toBe(text);
  }
});
it("crossfades the end into the consumed loop head", () => {
  const t = Float32Array.of(0, 1, 0.5, 0, 0, 0);
  joinLoop(t, 1, 2);
  expect(Array.from(t)).toEqual([0, 1, 0.5, 0, 0.5, 0.5]);
});
it("trims across channels, snaps to zero and detects abrupt joins", () => {
  const t = new Float32Array(1000);
  t.fill(0.8, 100, 700);
  t.fill(-0.8, 700, 900);
  const b = {
    numberOfChannels: 1,
    length: 1000,
    duration: 1,
    sampleRate: 1000,
    getChannelData: () => t,
  } as unknown as AudioBuffer;
  expect(trimSilence(b)).toEqual({ start: 0.1, end: 0.9 });
  expect(nearestZero(b, 0.703)).toBe(0.7);
  expect(seamWarnings(b, 0.1, 0.9)).toHaveLength(1);
  expect(seamWarnings(b, 0, 1)).toHaveLength(1);
});
it("keeps transparent sprite edges clean through blur", () => {
  const data = Uint8ClampedArray.of(0, 0, 0, 0, 255, 0, 0, 255, 0, 0, 0, 0);
  const result = processPixels(data, 3, 1, { ...imageDefaults(3, 1), stack: [effect("blur", 1)] }, 1);
  expect(result[0]).toBe(255);
  expect(result[3]).toBeGreaterThan(0);
  expect(result[3]).toBeLessThan(255);
});
it("applies enabled image effects in order and limits allocations", () => {
  const run = (stack: ReturnType<typeof effect>[]) =>
    processPixels(Uint8ClampedArray.of(100, 50, 0, 51), 1, 1, { ...imageDefaults(1, 1), stack }, 1);
  const a = effect("light", 50),
    b = effect("contrast", 180);
  expect(run([a, b])).not.toEqual(run([b, a]));
  expect(run([{ ...a, enabled: false }])).toEqual(run([]));
  expect(run([a, b])[3]).toBe(51);
  expect(imageValid(imageDefaults(8192, 8192))).toBe(false);
  expect(imageValid(imageDefaults(1920, 1080))).toBe(true);
});
it("finds an inserted image expression by exact project path", () => {
  const img = {
    rel_path: "images/scene A_edit.png",
    spec: "scene a edit",
    abs_path: "",
    tag: "scene",
    attrs: [],
    is_gui: false,
    explicit_def: false,
  };
  expect(resolveImageAsset([img], 'expression "images/scene A_edit.png"')).toBe(img);
});
it("keeps distinct show expression sprites on stage with resolved tags", () => {
  const index = {
    root_path: "",
    game_path: "",
    name: "test",
    scripts: [],
    characters: [],
    audio: [],
    images: [
      {
        rel_path: "images/sylvie_edit.png",
        abs_path: "/game/images/sylvie_edit.png",
        spec: "sylvie edit",
        tag: "sylvie",
        attrs: ["edit"],
        is_gui: false,
        explicit_def: false,
      },
      {
        rel_path: "images/eileen_edit.png",
        abs_path: "/game/images/eileen_edit.png",
        spec: "eileen edit",
        tag: "eileen",
        attrs: ["edit"],
        is_gui: false,
        explicit_def: false,
      },
    ],
  };
  const src = `label start:\n    show expression "images/sylvie_edit.png" at left\n    show expression "images/eileen_edit.png" at right\n`;
  const state = evaluateSceneState(index, src, 3);
  expect(state.characters.map((c) => c.tag)).toEqual(["sylvie", "eileen"]);
});
