/**
 * A cheap, deterministic hallucination check: identifiers the story puts in `inline code`
 * should appear somewhere in the analyzed code. Misses are reported as warnings, never
 * silently "fixed": they may be legitimate (a library API) or invented.
 */
import type { StoryDraft } from "../story/stage-schemas.js";

const IDENTIFIER = /^[A-Za-z_$][\w$]*(?:(?:\.|::|#)[A-Za-z_$][\w$]*)*(?:\(\))?$/;
const IGNORE = new Set([
  "true", "false", "null", "undefined", "none", "nil", "self", "this", "async", "await", "return", "const", "let", "var",
  "function", "class", "import", "export", "if", "else", "for", "while", "try", "catch", "throw", "new", "string", "number",
  "boolean", "int", "float", "object", "array", "map", "set", "promise", "error", "void", "any", "unknown", "never",
]);

export function inlineCodeSpans(markdown: string): string[] {
  const spans: string[] = [];
  const withoutFences = markdown.replace(/```[\s\S]*?```/g, "");
  for (const m of withoutFences.matchAll(/`([^`\n]+)`/g)) spans.push(m[1]!.trim());
  return spans;
}

/** Returns the identifiers mentioned in the draft's prose that never occur in `corpus`. */
export function findUngroundedIdentifiers(draft: StoryDraft, corpus: string): { identifier: string; where: string }[] {
  const texts: { where: string; text: string }[] = [
    { where: "overview", text: [draft.problem, draft.solution, draft.prerequisites, draft.readingGuide].join("\n") },
    ...draft.chapters.flatMap((c) => [
      { where: `chapter "${c.title}"`, text: [c.goal, c.whyHere, c.narrative, c.fromPrevious, c.toNext].join("\n") },
      ...c.sections.map((s) => ({ where: `section "${s.title}"`, text: [s.why, s.how, s.interactions, ...s.decisions, ...s.assumptions].join("\n") })),
    ]),
    ...draft.reviewIntentions.map((r) => ({ where: `review intention "${r.question}"`, text: `${r.question}\n${r.why}` })),
    ...draft.risks.map((r) => ({ where: `risk "${r.title}"`, text: `${r.description}\n${r.mitigation}` })),
  ];
  const misses: { identifier: string; where: string }[] = [];
  const seen = new Set<string>();
  for (const { where, text } of texts) {
    for (const span of inlineCodeSpans(text)) {
      if (!IDENTIFIER.test(span)) continue;
      const bare = span.replace(/\(\)$/, "");
      if (IGNORE.has(bare.toLowerCase()) || bare.length < 3) continue;
      const parts = bare.split(/\.|::|#/);
      const missing = parts.some((p) => p.length > 1 && !corpus.includes(p));
      if (missing && !seen.has(bare)) {
        seen.add(bare);
        misses.push({ identifier: bare, where });
      }
    }
  }
  return misses;
}
