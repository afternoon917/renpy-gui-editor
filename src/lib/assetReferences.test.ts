import { describe, expect, it } from "vitest";
import { findAssetPathReferences, replaceAssetPathReferences } from "./assetReferences";

describe("asset path references", () => {
  it("matches whole paths in string literals only", () => {
    const files = {
      "a.rpy": [
        "# play music \"audio/x.ogg\"",
        "play music 'audio/x.ogg'",
        'play music "x.ogg"',
        'play music "game/audio/x.ogg"',
        'play music "audio/x.ogg.bak"',
        "play music audio.x",
      ].join("\n"),
    };
    expect(findAssetPathReferences(files, "audio/x.ogg").map((r) => r.line)).toEqual([2, 3, 4]);
  });

  it("leaves the short form alone when another asset has exactly that path", () => {
    const src = 'play music "theme.ogg"\nplay music "audio/theme.ogg"\n';
    const move = (assets: string[]) =>
      replaceAssetPathReferences(src, "audio/theme.ogg", "audio/bgm/theme.ogg", new Set(assets)).content;
    expect(move(["theme.ogg", "audio/theme.ogg"])).toBe('play music "theme.ogg"\nplay music "audio/bgm/theme.ogg"\n');
    expect(move(["audio/theme.ogg"])).toBe('play music "bgm/theme.ogg"\nplay music "audio/bgm/theme.ogg"\n');
  });

  it("keeps the written form, including text tags and CRLF", () => {
    const src = 'image a = "images/a.png"\r\n"{image=a.png} hi"\r\nimage b = "game/images/a.png"\r\n';
    expect(replaceAssetPathReferences(src, "images/a.png", "images/bg/a.png")).toEqual({
      content: 'image a = "images/bg/a.png"\r\n"{image=bg/a.png} hi"\r\nimage b = "game/images/bg/a.png"\r\n',
      count: 3,
    });
    expect(replaceAssetPathReferences('"a.png"', "images/a.png", "gui/a.png").content).toBe('"gui/a.png"');
  });
});
