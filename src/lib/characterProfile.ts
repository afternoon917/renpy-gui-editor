import { normalizeSpec, parseScript, resolveImageAsset } from "./renpyParser";
import type { CharacterDef, ImageAsset, ScriptBlock } from "./types";

export const PRESET_CHAR_TAGS = ["주인공", "히로인", "조연", "적대", "내레이터"] as const;
const CHAR_TAGS_STORAGE_KEY = "renpy-studio-char-tags-v1";

export interface SpriteOccurrence {
  file: string;
  line: number;
  context: string;
}

export interface SpriteUsage {
  spec: string;
  asset: ImageAsset | null;
  count: number;
  occurrences: SpriteOccurrence[];
}

export interface CharacterSpriteAsset extends ImageAsset {
  usageCount: number;
  firstOccurrence?: SpriteOccurrence;
}

export interface CharacterProfile {
  def: CharacterDef;
  effectiveTag: string | null;
  tagSource: "explicit" | "name_match" | "none";
  dialogueCount: number;
  dialogueSamples: { file: string; line: number; text: string }[];
  usedSprites: SpriteUsage[];
  availableSprites: CharacterSpriteAsset[];
  candidateImageTags: string[];
}

const parsedScripts = new Map<string, { content: string; blocks: ScriptBlock[] }>();

/** Every character's profile reads the same scripts, so each file is parsed once per content change. */
function parseScriptOnce(file: string, content: string): ScriptBlock[] {
  const hit = parsedScripts.get(file);
  if (hit && hit.content === content) return hit.blocks;
  const blocks = parseScript(content);
  if (parsedScripts.size >= 2000) parsedScripts.clear();
  parsedScripts.set(file, { content, blocks });
  return blocks;
}

export function listCandidateImageTags(images: ImageAsset[]): string[] {
  const tags = new Set<string>();
  for (const img of images) {
    if (img.is_gui) continue;
    const t = normalizeSpec(img.tag);
    if (!t || t === "bg" || t === "black" || t === "white") continue;
    tags.add(t);
  }
  return Array.from(tags).sort();
}

export function analyzeCharacterProfile(
  def: CharacterDef,
  allScriptContents: Record<string, string>,
  images: ImageAsset[],
): CharacterProfile {
  const gameImages = images.filter((i) => !i.is_gui);
  const candidateImageTags = listCandidateImageTags(images);

  let effectiveTag: string | null = null;
  let tagSource: "explicit" | "name_match" | "none" = "none";

  if (def.image_tag?.trim()) {
    effectiveTag = normalizeSpec(def.image_tag).split(/\s+/)[0] ?? null;
    tagSource = effectiveTag ? "explicit" : "none";
  } else if (def.display_name?.trim()) {
    const nameNorm = normalizeSpec(def.display_name);
    if (gameImages.some((i) => normalizeSpec(i.tag) === nameNorm)) {
      effectiveTag = nameNorm;
      tagSource = "name_match";
    }
  }

  let dialogueCount = 0;
  const dialogueSamples: { file: string; line: number; text: string }[] = [];
  const usedMap = new Map<string, SpriteUsage>();

  const recordSprite = (rawSpec: string, file: string, line: number, context: string) => {
    const norm = normalizeSpec(rawSpec);
    if (!norm) return;
    const asset = resolveImageAsset(images, norm);
    const key = asset ? asset.spec : norm;
    let entry = usedMap.get(key);
    if (!entry) {
      entry = { spec: key, asset, count: 0, occurrences: [] };
      usedMap.set(key, entry);
    }
    entry.count += 1;
    if (entry.occurrences.length < 30) {
      entry.occurrences.push({ file, line, context });
    }
  };

  for (const [file, content] of Object.entries(allScriptContents)) {
    if (file.startsWith("tl/")) continue;
    const blocks = parseScriptOnce(file, content);
    for (const b of blocks) {
      const k = b.kind;
      if (k.type === "dialogue" && k.speaker === def.var_name) {
        dialogueCount += 1;
        if (dialogueSamples.length < 12) {
          dialogueSamples.push({ file, line: b.start_line, text: k.text });
        }
        if (effectiveTag && k.attrs.length > 0) {
          recordSprite(`${effectiveTag} ${k.attrs.join(" ")}`, file, b.start_line, `${def.var_name} ${k.attrs.join(" ")} "..."`);
        }
      } else if (k.type === "show" && effectiveTag) {
        const showTag = normalizeSpec(k.image_spec).split(/\s+/)[0] ?? "";
        if (showTag === effectiveTag) {
          recordSprite(k.image_spec, file, b.start_line, b.raw_text.trim());
        }
      }
    }
  }

  const usedSprites = Array.from(usedMap.values()).sort((a, b) => b.count - a.count || a.spec.localeCompare(b.spec));
  const usedBySpec = new Map<string, SpriteUsage>();
  for (const u of usedSprites) {
    usedBySpec.set(u.spec, u);
    if (u.asset) usedBySpec.set(u.asset.spec, u);
  }

  const availableSprites: CharacterSpriteAsset[] = effectiveTag
    ? gameImages
        .filter((img) => normalizeSpec(img.tag) === effectiveTag)
        .map((img) => {
          const hit = usedBySpec.get(img.spec);
          return {
            ...img,
            usageCount: hit?.count ?? 0,
            firstOccurrence: hit?.occurrences[0],
          };
        })
        .sort((a, b) => b.usageCount - a.usageCount || a.spec.localeCompare(b.spec))
    : [];

  return {
    def,
    effectiveTag,
    tagSource,
    dialogueCount,
    dialogueSamples,
    usedSprites,
    availableSprites,
    candidateImageTags,
  };
}

type AllCharTagsStorage = Record<string, Record<string, string[]>>;

function readAllStorage(): AllCharTagsStorage {
  try {
    const raw = localStorage.getItem(CHAR_TAGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as AllCharTagsStorage) : {};
  } catch {
    return {};
  }
}

export function loadCharacterTagsMap(projectRoot: string): Record<string, string[]> {
  if (!projectRoot) return {};
  const all = readAllStorage();
  const map = all[projectRoot];
  return map && typeof map === "object" ? { ...map } : {};
}

export function saveCharacterTagsMap(projectRoot: string, map: Record<string, string[]>): void {
  if (!projectRoot) return;
  try {
    const all = readAllStorage();
    all[projectRoot] = map;
    localStorage.setItem(CHAR_TAGS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
}
