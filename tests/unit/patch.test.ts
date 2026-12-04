import { describe, expect, it } from "vitest";
import { changedWindows, parsePatch, toRanges } from "../../src/generator/github/patch.js";

const PATCH = [
  "@@ -1,4 +1,5 @@",
  " a",
  "-b",
  "+B",
  "+B2",
  " c",
  " d",
  "@@ -10,3 +11,2 @@ function tail() {",
  " x",
  "-y",
  " z",
  "\\ No newline at end of file",
].join("\n");

describe("parsePatch", () => {
  it("maps added lines to head numbers and anchors removed blocks", () => {
    const parsed = parsePatch(PATCH);
    expect(parsed.added).toEqual([{ start: 2, end: 3 }]);
    expect(parsed.removed).toEqual([
      { afterLine: 1, baseStart: 2, lines: ["b"] },
      { afterLine: 11, baseStart: 11, lines: ["y"] },
    ]);
    expect(parsed.hunks).toEqual([
      { baseStart: 1, baseLength: 4, headStart: 1, headLength: 5 },
      { baseStart: 10, baseLength: 3, headStart: 11, headLength: 2 },
    ]);
  });

  it("handles a new file and ignores git headers", () => {
    const parsed = parsePatch("diff --git a/x b/x\n--- /dev/null\n+++ b/x\n@@ -0,0 +1,3 @@\n+one\n+two\n+three\n");
    expect(parsed.added).toEqual([{ start: 1, end: 3 }]);
    expect(parsed.removed).toEqual([]);
  });

  it("handles a deleted file", () => {
    const parsed = parsePatch("@@ -1,2 +0,0 @@\n-one\n-two");
    expect(parsed.removed).toEqual([{ afterLine: 0, baseStart: 1, lines: ["one", "two"] }]);
  });

  it("separates interleaved removals into blocks", () => {
    const parsed = parsePatch("@@ -1,4 +1,4 @@\n-a\n+A\n-b\n+B\n c\n d");
    expect(parsed.removed.map((b) => b.afterLine)).toEqual([0, 1]);
    expect(parsed.added).toEqual([{ start: 1, end: 2 }]);
  });
});

describe("ranges", () => {
  it("merges consecutive lines", () => {
    expect(toRanges([5, 1, 2, 3, 7, 6])).toEqual([
      { start: 1, end: 3 },
      { start: 5, end: 7 },
    ]);
  });

  it("widens changes into windows", () => {
    const windows = changedWindows({ added: [{ start: 10, end: 12 }], removed: [{ afterLine: 30, baseStart: 28, lines: ["x"] }] }, 2);
    expect(windows).toEqual([
      { start: 8, end: 14 },
      { start: 28, end: 33 },
    ]);
  });
});
