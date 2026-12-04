import { describe, expect, it } from "vitest";
import { applyVerification } from "../../src/generator/story/verification.js";
import type { StoryDraft } from "../../src/generator/story/stage-schemas.js";
import { findUngroundedIdentifiers, inlineCodeSpans } from "../../src/generator/validation/grounding.js";
import { findReferenceIssues, sanitizeDraft, slugify } from "../../src/generator/validation/references.js";

const files = new Map([
  ["src/a.ts", { totalLines: 20 }],
  ["src/b.ts", { totalLines: 5 }],
]);

function draft(): StoryDraft {
  const section = (id: string, path: string, startLine: number, endLine: number) => ({
    id, title: `Section ${id}`, path, startLine, endLine, focus: [{ start: startLine, end: startLine }],
    why: "Because `computeTotal` needs it.", how: "", decisions: [], interactions: "", assumptions: [], confidence: "verified" as const,
  });
  return {
    headline: "h", problem: "p", solution: "s", prerequisites: "", keyConcepts: [], readingGuide: "", fileRoles: [],
    chapters: [
      { id: "Intro Chapter", title: "Intro", goal: "", whyHere: "", narrative: "n", fromPrevious: "", toNext: "", sections: [section("one", "src/a.ts", 2, 8), section("two", "src/b.ts", 3, 9)] },
      { id: "ghost", title: "Ghost", goal: "", whyHere: "", narrative: "", fromPrevious: "", toNext: "", sections: [section("three", "src/missing.ts", 1, 2)] },
    ],
    relationships: [{ from: "src/a.ts", to: "src/missing.ts", kind: "calls", description: "" }],
    reviewIntentions: [{ id: "check", question: "q", why: "w", priority: "high", category: "correctness", chapterIds: ["Intro Chapter", "nope"], evidence: [{ path: "src/a.ts", startLine: 30, endLine: 40, note: "" }] }],
    risks: [],
    testing: { summary: "", behaviors: [], gaps: [] },
    uncertainties: [],
  };
}

describe("reference checks", () => {
  it("phrases every problem so the model can fix it", () => {
    const issues = findReferenceIssues(draft(), files);
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.stringContaining('section "two"'),
        expect.stringContaining("src/missing.ts"),
        expect.stringContaining("unknown chapter \"nope\""),
        expect.stringMatching(/review intention "check" evidence: src\/a\.ts:30-40 goes past the end/),
      ]),
    );
  });

  it("sanitizes: clamps ranges, drops unknown files and empty chapters, slugifies ids", () => {
    const { draft: clean, warnings } = sanitizeDraft(draft(), files);
    expect(clean.chapters.map((c) => c.id)).toEqual(["intro-chapter"]);
    expect(clean.chapters[0]!.sections.map((s) => [s.id, s.startLine, s.endLine])).toEqual([
      ["one", 2, 8],
      ["two", 3, 5],
    ]);
    expect(clean.reviewIntentions[0]!.chapterIds).toEqual(["intro-chapter"]);
    expect(clean.reviewIntentions[0]!.evidence[0]).toMatchObject({ startLine: 20, endLine: 20 });
    expect(clean.relationships).toEqual([]);
    expect(findReferenceIssues(clean, files)).toEqual([]);
    expect(warnings.join("\n")).toMatch(/Dropped section "Section three"/);
  });

  it("slugifies to safe ids", () => {
    expect(slugify("Hello, World! Über", "x")).toBe("hello-world-uber");
    expect(slugify("!!!", "fallback")).toBe("fallback");
  });
});

describe("grounding", () => {
  it("finds inline identifiers that do not exist in the code", () => {
    const d = draft();
    d.chapters[0]!.narrative = "Calls `computeTotal()` and `invent.this` and `x-header` and `true`.";
    const misses = findUngroundedIdentifiers(d, "function computeTotal() {}");
    expect(misses.map((m) => m.identifier)).toEqual(["invent.this"]);
  });

  it("ignores code inside fences", () => {
    expect(inlineCodeSpans("```\n`not this`\n```\nbut `this`")).toEqual(["this"]);
  });
});

describe("applyVerification", () => {
  it("rewrites, marks uncertain, removes, and reports what it could not apply", () => {
    const d = sanitizeDraft(draft(), files).draft;
    const outcome = applyVerification(d, [
      { target: "section", id: "one", field: "why", issue: "wrong", action: "rewrite", replacement: "Corrected." },
      { target: "section", id: "two", field: "how", issue: "unsupported", action: "mark-uncertain", replacement: "" },
      { target: "intention", id: "check", field: "none", issue: "duplicate", action: "remove", replacement: "" },
      { target: "risk", id: "nothing", field: "description", issue: "x", action: "remove", replacement: "" },
    ]);
    const [one, two] = outcome.draft.chapters[0]!.sections;
    expect(one!.why).toBe("Corrected.");
    expect(two!.confidence).toBe("uncertain");
    expect(two!.assumptions.at(-1)).toBe("Fact-check: unsupported");
    expect(outcome.draft.reviewIntentions).toEqual([]);
    expect(outcome.applied).toHaveLength(3);
    expect(outcome.skipped).toEqual([expect.stringContaining('risk "nothing"')]);
  });
});
