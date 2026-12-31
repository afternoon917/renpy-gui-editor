import { describe, expect, it } from "vitest";
import { zipNotices } from "./zipNotices";

const base = { output_path: "a.zip", file_count: 1, size_bytes: 1 };

describe("zipNotices", () => {
  it("is empty for a plain result", () => {
    expect(zipNotices(base)).toEqual([]);
  });

  it("lists unverified saves, sensitive files and skipped files", () => {
    const files = ["a", "b", "c", "d", "e", "f"].map((n) => `${n}.key`);
    const notices = zipNotices({ ...base, unverified: true, sensitive_files: files, skipped_files: ["x.png"] });
    expect(notices).toHaveLength(3);
    expect(notices[1]).toContain("a.key, b.key, c.key, d.key, e.key 외 1개");
    expect(notices[2]).toContain("x.png");
  });

  it("does not repeat sensitive files the backend already describes", () => {
    expect(zipNotices({ ...base, sensitive_files: ["a.key"], warnings: ["서명 키: a.key"] })).toEqual(["서명 키: a.key"]);
  });
});
