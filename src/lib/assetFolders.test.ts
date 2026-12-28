import { describe, expect, it } from "vitest";
import {
  buildAssetFolderTree,
  filterAssetsInFolder,
  listDirectChildFolders,
  listFolderChoices,
  normalizeNewFolderPath,
  parentDirOf,
  previewMoveImpact,
} from "./assetFolders";

describe("assetFolders", () => {
  it("builds nested image folder tree with direct and total counts and keeps gui separate", () => {
    const rels = [
      "images/bg club.jpg",
      "images/chars/sylvie/smile.png",
      "images/chars/sylvie/normal.png",
      "images/chars/hero.png",
      "gui/textbox.png",
      "gui/button/idle.png",
    ];
    const tree = buildAssetFolderTree("image", rels, ["images/empty_cg"]);
    expect(tree.map((n) => n.path)).toEqual(["images", "gui"]);

    const images = tree[0];
    expect(images.directCount).toBe(1);
    expect(images.totalCount).toBe(4);
    expect(images.children.map((c) => c.path)).toEqual(["images/chars", "images/empty_cg"]);

    const chars = images.children[0];
    expect(chars.directCount).toBe(1);
    expect(chars.totalCount).toBe(3);
    expect(chars.children[0].path).toBe("images/chars/sylvie");
    expect(chars.children[0].directCount).toBe(2);

    const gui = tree[1];
    expect(gui.directCount).toBe(1);
    expect(gui.totalCount).toBe(2);
    expect(listDirectChildFolders(tree, "images").map((c) => c.name)).toEqual(["chars", "empty_cg"]);
  });

  it("handles root audio files like illurock.opus alongside audio/ subfolders", () => {
    const rels = ["illurock.opus", "audio/bgm/theme.ogg", "audio/sfx/click.wav"];
    const tree = buildAssetFolderTree("audio", rels, ["audio/voice"]);
    expect(tree.map((n) => n.path)).toEqual(["audio", ""]);
    expect(tree[0].totalCount).toBe(2);
    expect(tree[1].name).toBe("game/ 루트");
    expect(tree[1].directCount).toBe(1);
    expect(listFolderChoices("audio", rels, ["audio/voice"])).toContain("audio/voice");
    expect(listFolderChoices("audio", rels, ["audio/voice"])).toContain("");
  });

  it("validates and normalizes new folder paths", () => {
    expect(normalizeNewFolderPath("image", "images", "bg")).toEqual({ ok: true, path: "images/bg" });
    expect(normalizeNewFolderPath("image", "images", "chars/eileen")).toEqual({
      ok: true,
      path: "images/chars/eileen",
    });
    expect(normalizeNewFolderPath("audio", "", "bgm")).toEqual({ ok: true, path: "audio/bgm" });
    expect(normalizeNewFolderPath("image", "images", "").ok).toBe(false);
    expect(normalizeNewFolderPath("image", "images", "../escape").ok).toBe(false);
    expect(normalizeNewFolderPath("image", "images", "bad:name").ok).toBe(false);
    expect(normalizeNewFolderPath("audio", "audio", "sfx/ui")).toEqual({ ok: true, path: "audio/sfx/ui" });
  });

  it("filters assets directly, recursively, and by search query", () => {
    const items = [
      { rel_path: "images/bg club.jpg" },
      { rel_path: "images/bg/school.jpg" },
      { rel_path: "images/bg/night/roof.jpg" },
      { rel_path: "gui/textbox.png" },
    ];
    expect(filterAssetsInFolder(items, "images", false, "").map((i) => i.rel_path)).toEqual([
      "images/bg club.jpg",
    ]);
    expect(filterAssetsInFolder(items, "images", true, "").map((i) => i.rel_path)).toEqual([
      "images/bg club.jpg",
      "images/bg/school.jpg",
      "images/bg/night/roof.jpg",
    ]);
    expect(filterAssetsInFolder(items, "images", true, "roof").map((i) => i.rel_path)).toEqual([
      "images/bg/night/roof.jpg",
    ]);
    expect(filterAssetsInFolder(items, null, false, "textbox").map((i) => i.rel_path)).toEqual([
      "gui/textbox.png",
    ]);
    expect(parentDirOf("illurock.opus")).toBe("");
  });

  it("computes Ren'Py image tag impact when moving files between folders", () => {
    const noChange = previewMoveImpact("image", "images/bg club.jpg", "images/bg");
    expect(noChange.nextRel).toBe("images/bg/bg club.jpg");
    // In Ren'Py, deriveImageSpec strips folder prefix or includes subfolder attrs
    expect(typeof noChange.oldSpec).toBe("string");
    expect(typeof noChange.newSpec).toBe("string");

    const ch1 = previewMoveImpact("image", "images/bg club.jpg", "images/ch1");
    expect(ch1.nextRel).toBe("images/ch1/bg club.jpg");
    expect(ch1.specChanged).toBe(true);

    const aud = previewMoveImpact("audio", "illurock.opus", "audio/bgm");
    expect(aud.nextRel).toBe("audio/bgm/illurock.opus");
    expect(aud.specChanged).toBe(false);
  });
});
