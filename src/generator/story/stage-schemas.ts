/**
 * Schemas for what the AI returns at each stage of the methodology.
 *
 * These are deliberately different from the StoryDocument contract: the AI only produces
 * content (narrative, explanations, references by path and line). Source code, diffs, links
 * and metadata are always attached by the generator from the real repository snapshot,
 * so the model can never invent code that the reviewer will see.
 *
 * Every field is required (empty strings and arrays are allowed) so the schemas work with
 * strict structured-output modes.
 */
import { z } from "zod";

const confidence = z.enum(["verified", "inferred", "uncertain"]);

const ref = z.object({
  path: z.string().describe("Repository path exactly as listed in the context."),
  startLine: z.number().int().describe("First line, numbered as shown in the context (head version; base version for removed files)."),
  endLine: z.number().int().describe("Last line, inclusive."),
  note: z.string().describe("Why this location matters."),
});
export type DraftRef = z.infer<typeof ref>;

// --- Stage 1: explore -------------------------------------------------------

export const ExploreResultSchema = z.object({
  understanding: z.string().describe("Two or three sentences: what you believe the pull request does, before reading more."),
  requests: z
    .array(
      z.object({
        path: z.string().describe("A path from the repository map."),
        reason: z.string().describe("What you expect to learn from it."),
      }),
    )
    .describe("Unchanged repository files you need to read to understand the change."),
});
export type ExploreResult = z.infer<typeof ExploreResultSchema>;

// --- Stage 2: analyze -------------------------------------------------------

export const AnalysisResultSchema = z.object({
  objective: z.object({
    problem: z.string().describe("What problem is being solved."),
    behaviorChange: z.string().describe("What behavior changes for users or callers."),
    motivation: z.string().describe("Why the change is necessary. Say so if the context does not tell you."),
    prerequisites: z.array(z.string()).describe("What a reviewer must understand before reading the code."),
  }),
  architecture: z.object({
    summary: z.string(),
    components: z.array(
      z.object({
        path: z.string(),
        responsibility: z.string(),
        changed: z.boolean(),
      }),
    ),
    flows: z
      .array(z.object({ name: z.string(), steps: z.array(z.string()) }))
      .describe("Execution or data flows the change participates in, as ordered steps."),
    conventions: z.array(z.string()).describe("Existing patterns in the codebase the change follows or departs from."),
  }),
  dependencies: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      kind: z.enum(["imports", "calls", "implements", "extends", "tests", "configures", "data-flow", "other"]),
      description: z.string(),
    }),
  ),
  readingPlan: z
    .array(
      z.object({
        title: z.string(),
        goal: z.string(),
        paths: z.array(z.string()),
        rationale: z.string().describe("Why this group comes at this position in the order."),
      }),
    )
    .describe("Ordered groups of changes, optimized for understanding rather than file order."),
  openQuestions: z.array(z.object({ question: z.string(), why: z.string() })),
});
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;

// --- Stage 3: compose -------------------------------------------------------

export const DraftSectionSchema = z.object({
  id: z.string().describe("Short slug, unique within the story."),
  title: z.string(),
  path: z.string(),
  startLine: z.number().int(),
  endLine: z.number().int(),
  focus: z.array(z.object({ start: z.number().int(), end: z.number().int() })),
  why: z.string().describe("Why this code exists and what problem it solves or prevents. Never a line-by-line paraphrase."),
  how: z.string(),
  decisions: z.array(z.string()),
  interactions: z.string(),
  assumptions: z.array(z.string()),
  confidence,
});
export type DraftSection = z.infer<typeof DraftSectionSchema>;

export const DraftChapterSchema = z.object({
  id: z.string(),
  title: z.string(),
  goal: z.string(),
  whyHere: z.string(),
  narrative: z.string(),
  fromPrevious: z.string(),
  toNext: z.string(),
  sections: z.array(DraftSectionSchema),
});
export type DraftChapter = z.infer<typeof DraftChapterSchema>;

export const StoryDraftSchema = z.object({
  headline: z.string(),
  problem: z.string(),
  solution: z.string(),
  prerequisites: z.string(),
  keyConcepts: z.array(z.object({ term: z.string(), explanation: z.string() })),
  readingGuide: z.string(),
  fileRoles: z.array(z.object({ path: z.string(), role: z.string() })),
  chapters: z.array(DraftChapterSchema),
  relationships: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      kind: z.enum(["imports", "calls", "implements", "extends", "tests", "configures", "data-flow", "other"]),
      description: z.string(),
    }),
  ),
  reviewIntentions: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      why: z.string(),
      priority: z.enum(["high", "medium", "low"]),
      category: z.enum([
        "correctness",
        "edge-case",
        "error-handling",
        "concurrency",
        "compatibility",
        "security",
        "performance",
        "testing",
        "conventions",
        "other",
      ]),
      chapterIds: z.array(z.string()),
      evidence: z.array(ref),
    }),
  ),
  risks: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
      severity: z.enum(["high", "medium", "low"]),
      confidence,
      mitigation: z.string(),
      evidence: z.array(ref),
    }),
  ),
  testing: z.object({
    summary: z.string(),
    behaviors: z.array(
      z.object({
        behavior: z.string(),
        status: z.enum(["covered", "partial", "missing", "unknown"]),
        evidence: z.array(ref),
      }),
    ),
    gaps: z.array(z.string()),
  }),
  uncertainties: z.array(
    z.object({
      statement: z.string(),
      kind: z.enum(["assumption", "unverified", "question", "context-limit"]),
      reason: z.string(),
    }),
  ),
});
export type StoryDraft = z.infer<typeof StoryDraftSchema>;

// --- Stage 5: verify --------------------------------------------------------

export const VerificationResultSchema = z.object({
  summary: z.string(),
  findings: z.array(
    z.object({
      target: z.enum(["section", "chapter", "risk", "intention"]),
      id: z.string().describe("Id of the section, chapter, risk or review intention."),
      field: z
        .enum(["why", "how", "interactions", "narrative", "goal", "description", "question", "none"])
        .describe("The text field the finding is about."),
      issue: z.string().describe("What is wrong, citing the code that contradicts or fails to support it."),
      action: z
        .enum(["rewrite", "mark-uncertain", "remove"])
        .describe("rewrite: replace the field with `replacement`. mark-uncertain: keep but flag. remove: drop the element."),
      replacement: z.string().describe("Corrected text for rewrite; empty otherwise."),
    }),
  ),
});
export type VerificationResult = z.infer<typeof VerificationResultSchema>;
export type VerificationFinding = VerificationResult["findings"][number];
