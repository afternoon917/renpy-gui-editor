import { describe, expect, it } from "vitest";
import { isBundledSampleProject } from "./sampleProject";
import type { ProjectIndex } from "./types";

const index = (root_path: string, ...names: string[]) =>
  ({
    root_path,
    scripts: [{ rel_path: "script.rpy", labels: names.map((name) => ({ name })) }],
  }) as unknown as ProjectIndex;

describe("isBundledSampleProject", () => {
  it("accepts the browser and desktop sample copies", () => {
    expect(isBundledSampleProject(index("/sample-project", "start", "rightaway"))).toBe(true);
    expect(isBundledSampleProject(index("C:\\data\\sample-project\\", "start", "rightaway"))).toBe(true);
  });

  it("rejects other projects", () => {
    expect(isBundledSampleProject(null)).toBe(false);
    expect(isBundledSampleProject(index("/home/me/my_novel", "start", "rightaway"))).toBe(false);
    expect(isBundledSampleProject(index("/home/me/sample-project", "start"))).toBe(false);
  });
});
