export type ScriptTemplateId = "label" | "characters" | "empty";
export type TranslationTemplateId = "strings" | "dialogue" | "empty";

const FORBIDDEN_WINDOWS_CHARS = /[<>:"|?*\x00-\x1f]/;

export function sanitizeScriptRelPath(raw: string): { ok: true; relPath: string } | { ok: false; error: string } {
  const normalized = raw.trim().replace(/\\/g, "/").replace(/^\/+/, "").replace(/^\.\//, "");
  if (!normalized) return { ok: false, error: "파일 이름을 입력하세요." };

  const rawParts = normalized.split("/").filter((s) => s.length > 0 && s !== ".");
  if (rawParts.length === 0) return { ok: false, error: "올바른 파일 이름을 입력하세요." };

  const cleanParts: string[] = [];
  for (const seg of rawParts) {
    if (seg === "..") {
      return { ok: false, error: "상위 폴더(..) 경로는 허용되지 않습니다." };
    }
    if (FORBIDDEN_WINDOWS_CHARS.test(seg)) {
      return { ok: false, error: "파일명에 < > : \" | ? * 문자를 사용할 수 없습니다." };
    }
    const stripped = seg.replace(/[ .]+$/, "");
    if (!stripped) {
      return { ok: false, error: "올바르지 않은 경로 세그먼트입니다." };
    }
    cleanParts.push(stripped);
  }

  let joined = cleanParts.join("/");
  if (!joined.toLowerCase().endsWith(".rpy")) {
    joined += ".rpy";
  }
  return { ok: true, relPath: joined };
}

export function buildTranslationRelPath(
  lang: string,
  filename: string,
): { ok: true; relPath: string } | { ok: false; error: string } {
  const cleanLang = lang.trim().toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(cleanLang)) {
    return { ok: false, error: "언어 코드는 영문/숫자/_/- 만 사용할 수 있습니다 (예: korean)." };
  }
  const cleanFile = sanitizeScriptRelPath(filename.trim().replace(/^tl\/[^/]+\//i, ""));
  if (!cleanFile.ok) return cleanFile;
  return { ok: true, relPath: `tl/${cleanLang}/${cleanFile.relPath}` };
}

function stemToLabel(relPath: string): string {
  const base = relPath.split("/").pop()?.replace(/\.rpy$/i, "") ?? "scene";
  const slug = base.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
  if (!slug || /^\d/.test(slug)) return `scene_${slug || "new"}`;
  return slug;
}

export function buildScriptTemplate(relPath: string, template: ScriptTemplateId): string {
  const lbl = stemToLabel(relPath);
  if (template === "empty") {
    return `# ${relPath}\n`;
  }
  if (template === "characters") {
    return `# ${relPath} — 캐릭터 정의\n\ndefine new_char = Character(_("New Character"), color="#c8e6ff", image="sylvie")\n`;
  }
  return `# ${relPath}\n\nlabel ${lbl}:\n    scene black with fade\n    "새 장면 대사를 입력하세요."\n    return\n`;
}

function escapePyString(str: string): string {
  return str.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function buildTranslationTemplate(
  lang: string,
  sourceFile: string,
  sourceContent: string,
  mode: TranslationTemplateId,
): string {
  const cleanLang = lang.trim().toLowerCase() || "korean";
  const header = `# Translation file (${cleanLang}) for ${sourceFile}\n`;
  if (mode === "empty") {
    return `${header}\ntranslate ${cleanLang} strings:\n\n    # old "..."\n    # new "..."\n`;
  }
  if (mode === "strings") {
    const found: string[] = [];
    const seen = new Set<string>();
    const re = /_\(\s*(["'])((?:\\.|(?!\1).)*)\1\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(sourceContent)) !== null) {
      const val = m[2];
      if (!seen.has(val)) {
        seen.add(val);
        found.push(val);
      }
    }
    if (found.length === 0) {
      return `${header}\ntranslate ${cleanLang} strings:\n\n    old "Hello"\n    new "안녕하세요"\n`;
    }
    const entries = found
      .slice(0, 80)
      .map((s) => `    old "${escapePyString(s)}"\n    new "${escapePyString(s)}"`)
      .join("\n\n");
    return `${header}\ntranslate ${cleanLang} strings:\n\n${entries}\n`;
  }
  // dialogue skeleton
  const lblMatch = sourceContent.match(/^label\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/m);
  const lbl = lblMatch ? lblMatch[1] : stemToLabel(sourceFile);
  return `${header}\ntranslate ${cleanLang} ${lbl}_01:\n\n    # "원본 대사를 여기에 참고용으로 작성"\n    "번역된 대사를 입력하세요."\n`;
}
