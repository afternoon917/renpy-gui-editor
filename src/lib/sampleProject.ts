import type { ProjectIndex } from "./types";

/** The bundled The Question sample: always opened from a sample-project folder, with its own labels */
export function isBundledSampleProject(
  index: Pick<ProjectIndex, "root_path" | "scripts"> | null | undefined,
): boolean {
  if (!index) return false;
  const folder = index.root_path.split(/[\\/]/).filter(Boolean).pop();
  if (folder !== "sample-project") return false;
  const script = index.scripts.find((s) => s.rel_path === "script.rpy");
  return Boolean(script?.labels.some((l) => l.name === "rightaway"));
}
