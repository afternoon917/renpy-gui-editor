import { findAssetPathReferences, type AssetPathReference } from "./assetReferences";
import { normalizeSpec, resolveImageAsset, scanStatements, splitLinesPreserve } from "./renpyParser";
import type { ImageAsset } from "./types";

/** scene/show/hide 문에서 이미지 이름 토큰만 꺼낸다. 화면·텍스트·expression 표시는 null. */
function statementImage(code: string): { verb: string; tokens: string[] } | null {
  const m = code.match(/^(scene|show|hide)\s+(.+?)\s*:?$/);
  if (!m || /^(screen|text|expression|layer)\b/.test(m[2])) return null;
  const name = m[2].split(/(?:^|\s+)(?:at|as|behind|onlayer|zorder|with)(?:\s+|$)/)[0];
  const tokens = normalizeSpec(name).split(" ").filter(Boolean);
  return tokens.length > 0 ? { verb: m[1], tokens } : null;
}

const covers = (outer: string[], inner: string[]) =>
  outer[0] === inner[0] && inner.slice(1).every((t) => outer.includes(t, 1));
const same = (a: string[], b: string[]) => covers(a, b) && covers(b, a);

/** 이미지를 이름(scene/show/hide)이나 파일 경로 문자열로 쓰는 줄. tl/ 파일은 제외한다. */
export function findImageUsages(
  files: Record<string, string>,
  image: Pick<ImageAsset, "spec" | "rel_path">,
  images: ImageAsset[] = [],
): AssetPathReference[] {
  const sources = Object.fromEntries(Object.entries(files).filter(([file]) => !file.startsWith("tl/")));
  const want = normalizeSpec(image.spec).split(" ");
  const specs = images.map((i) => normalizeSpec(i.spec).split(" "));
  const out = new Map<string, AssetPathReference>();
  const paths = new Set(images.map((i) => i.rel_path));
  for (const ref of findAssetPathReferences(sources, image.rel_path, paths)) out.set(`${ref.file}:${ref.line}`, ref);

  for (const [file, source] of Object.entries(sources)) {
    const { lines } = splitLinesPreserve(source);
    for (const stmt of scanStatements(lines)) {
      if (stmt.inOther) continue;
      const used = statementImage(stmt.code);
      if (!used) continue;
      let hit = same(want, used.tokens);
      // "show eileen"처럼 속성을 줄여 쓴 문장은 실제로 고르는 이미지일 때만 센다.
      if (!hit && used.verb !== "hide" && covers(want, used.tokens) && !specs.some((s) => same(s, used.tokens))) {
        const picked = resolveImageAsset(images, used.tokens.join(" "));
        hit = picked?.rel_path === image.rel_path && picked.spec === image.spec;
      }
      if (hit) out.set(`${file}:${stmt.start + 1}`, { file, line: stmt.start + 1, text: lines[stmt.start].trim() });
    }
  }
  return [...out.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}
