import { describe, expect, it } from "vitest";
import type { FileSnapshot } from "../../src/schemas/story.js";
import { highlightLines } from "../../src/player/code-viewer/highlight.js";
import { buildFileRows, embeddedLineCount, rowInRange, sliceRows, sourceText, type LineRow } from "../../src/player/code-viewer/rows.js";
import { splitHighlightedHtml } from "../../src/player/code-viewer/split-lines.js";

function snapshot(partial: Partial<FileSnapshot>): FileSnapshot {
  return {
    id: "f", path: "src/f.ts", previousPath: null, status: "modified", language: "typescript", role: "", isTest: false,
    stats: { additions: 0, deletions: 0 }, lineSide: "head", content: { totalLines: 0, segments: [] }, diff: { added: [], removed: [] },
    links: { source: null, diff: null }, ...partial,
  };
}

const modified = snapshot({
  content: { totalLines: 5, segments: [{ start: 1, lines: ["a", "B", "B2", "c", "d"] }] },
  diff: { added: [{ start: 2, end: 3 }], removed: [{ afterLine: 1, baseStart: 2, lines: ["b"] }] },
});

const describeRow = (r: ReturnType<typeof buildFileRows>[number]) => (r.kind === "gap" ? `gap ${r.start}-${r.end}` : `${r.change} ${r.oldNo ?? "·"}/${r.newNo ?? "·"} ${r.text}`);

describe("buildFileRows", () => {
  it("interleaves removed lines and maps base and head line numbers", () => {
    expect(buildFileRows(modified).map(describeRow)).toEqual(["ctx 1/1 a", "del 2/· b", "add ·/2 B", "add ·/3 B2", "ctx 3/4 c", "ctx 4/5 d"]);
  });

  it("shows gaps for lines that are not embedded", () => {
    const windowed = snapshot({ status: "context", diff: null, content: { totalLines: 20, segments: [{ start: 1, lines: ["l1", "l2"] }, { start: 10, lines: ["l10", "l11"] }] } });
    expect(buildFileRows(windowed).map(describeRow)).toEqual(["ctx 1/1 l1", "ctx 2/2 l2", "gap 3-9", "ctx 10/10 l10", "ctx 11/11 l11", "gap 12-20"]);
  });

  it("renders a removed file as deletions numbered on the base side", () => {
    const removed = snapshot({ status: "removed", lineSide: "base", diff: { added: [], removed: [] }, content: { totalLines: 2, segments: [{ start: 1, lines: ["x", "y"] }] } });
    expect(buildFileRows(removed).map(describeRow)).toEqual(["del 1/· x", "del 2/· y"]);
  });

  it("does not invent base numbers for added files", () => {
    const added = snapshot({ status: "added", diff: { added: [{ start: 1, end: 2 }], removed: [] }, content: { totalLines: 2, segments: [{ start: 1, lines: ["p", "q"] }] } });
    expect(buildFileRows(added).map(describeRow)).toEqual(["add ·/1 p", "add ·/2 q"]);
  });
});

describe("sliceRows and ranges", () => {
  it("includes removed lines anchored inside the window", () => {
    const rows = sliceRows(buildFileRows(modified), 2, 3);
    expect(rows.map(describeRow)).toEqual(["del 2/· b", "add ·/2 B", "add ·/3 B2"]);
    expect(rows.every((r) => r.kind === "line" && rowInRange(r as LineRow, 2, 3))).toBe(true);
  });

  it("trims gaps at the edges of a window", () => {
    const windowed = snapshot({ content: { totalLines: 20, segments: [{ start: 5, lines: ["l5", "l6"] }] } });
    expect(sliceRows(buildFileRows(windowed), 1, 8).map(describeRow)).toEqual(["ctx 5/5 l5", "ctx 6/6 l6"]);
  });

  it("copies the head lines of a range", () => {
    expect(sourceText(modified, 2, 4)).toBe("B\nB2\nc");
    expect(embeddedLineCount(modified)).toBe(5);
  });
});

describe("highlighting", () => {
  it("keeps spans balanced when a token crosses lines", () => {
    expect(splitHighlightedHtml('<span class="hl-comment">/* a\nb */</span>\nc')).toEqual(['<span class="hl-comment">/* a</span>', '<span class="hl-comment">b */</span>', "c"]);
    expect(splitHighlightedHtml('<span class="a"><span class="b">x\ny</span></span>')).toEqual(['<span class="a"><span class="b">x</span></span>', '<span class="a"><span class="b">y</span></span>']);
  });

  it("returns exactly one fragment per line for real code", () => {
    const lines = ["/**", " * docs", " */", "const s = `multi", "line ${x}`;", "if (a < b) return;"];
    const out = highlightLines(lines, "typescript");
    expect(out).toHaveLength(lines.length);
    expect(out[0]).toContain("hl-comment");
    expect(out[5]).toContain("&lt;");
  });

  it("escapes unknown languages instead of failing", () => {
    expect(highlightLines(["<b>"], "no-such-language")).toEqual(["&lt;b&gt;"]);
  });
});
