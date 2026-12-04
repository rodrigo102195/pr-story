/**
 * The PR Story document: the versioned contract between the generator and the player.
 *
 * The generator produces a StoryDocument; the player renders any valid StoryDocument.
 * Nothing in this contract is specific to a repository, language, or AI provider.
 */
import { z } from "zod";

export const STORY_SCHEMA_VERSION = "1.0.0";

const id = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, "ids are lowercase slugs: letters, digits and dashes")
  .describe("Stable identifier, unique within its collection.");

const markdown = z.string().describe("Markdown text (CommonMark subset; raw HTML is never rendered).");

const lineNumber = z.number().int().min(1);

export const LineRangeSchema = z
  .object({
    start: lineNumber,
    end: lineNumber,
  })
  .describe("Inclusive line range, numbered on the file's lineSide.");

export const LinksSchema = z
  .object({
    source: z.string().url().nullable().describe("Permalink to the source lines at the analyzed commit."),
    diff: z.string().url().nullable().describe("Link to the lines in the pull request diff view."),
  })
  .describe("Links back to the code host. They are plain navigation links, never fetched by the player.");

export const ConfidenceSchema = z
  .enum(["verified", "inferred", "uncertain"])
  .describe(
    "verified: directly supported by code in this document. inferred: a reasonable reading of the code that is not proven by it. uncertain: the generator could not establish this.",
  );

export const CodeRefSchema = z.object({
  fileId: id,
  startLine: lineNumber,
  endLine: lineNumber,
  note: z.string().describe("Why this location is relevant."),
  links: LinksSchema,
});

// ---------------------------------------------------------------------------
// Pull request metadata
// ---------------------------------------------------------------------------

export const PullRequestSchema = z.object({
  host: z.string().describe("Code host, e.g. github.com."),
  owner: z.string(),
  repo: z.string(),
  number: z.number().int().positive(),
  title: z.string(),
  url: z.string().url(),
  author: z.object({ login: z.string(), url: z.string().url().nullable() }),
  state: z.enum(["open", "closed", "merged"]),
  isDraft: z.boolean(),
  baseRef: z.string(),
  headRef: z.string(),
  baseSha: z.string(),
  headSha: z.string(),
  createdAt: z.string(),
  updatedAt: z.string().nullable(),
  description: markdown.describe("The pull request description as written by its author."),
  labels: z.array(z.string()),
  stats: z.object({
    commits: z.number().int().min(0),
    additions: z.number().int().min(0),
    deletions: z.number().int().min(0),
    changedFiles: z.number().int().min(0),
  }),
  commits: z.array(
    z.object({
      sha: z.string(),
      message: z.string(),
      author: z.string(),
      url: z.string().url().nullable(),
    }),
  ),
});

// ---------------------------------------------------------------------------
// Source snapshots
// ---------------------------------------------------------------------------

export const FileStatusSchema = z
  .enum(["added", "modified", "removed", "renamed", "context"])
  .describe("context: an unchanged file included because the story refers to it.");

export const SourceSegmentSchema = z.object({
  start: lineNumber.describe("Line number of the first entry in lines."),
  lines: z.array(z.string()),
});

export const RemovedBlockSchema = z.object({
  afterLine: z
    .number()
    .int()
    .min(0)
    .describe("Head line the removed block follows (0 = before the first line)."),
  baseStart: lineNumber.describe("Line number of the first removed line in the base version."),
  lines: z.array(z.string()),
});

export const FileDiffSchema = z.object({
  added: z.array(LineRangeSchema).describe("Ranges of head lines added or changed by the pull request."),
  removed: z.array(RemovedBlockSchema).describe("Blocks of base lines removed by the pull request."),
});

export const FileSnapshotSchema = z.object({
  id,
  path: z.string().min(1),
  previousPath: z.string().nullable(),
  status: FileStatusSchema,
  language: z.string().describe("Language hint for syntax highlighting (e.g. typescript, python, plaintext)."),
  role: z.string().describe("One sentence: this file's responsibility in the change."),
  isTest: z.boolean(),
  stats: z.object({ additions: z.number().int().min(0), deletions: z.number().int().min(0) }),
  lineSide: z
    .enum(["head", "base"])
    .describe("Which version line numbers refer to: head for most files, base for removed files."),
  content: z.object({
    totalLines: z.number().int().min(0),
    segments: z
      .array(SourceSegmentSchema)
      .describe("Embedded source. Large files may embed only the windows the story needs."),
  }),
  diff: FileDiffSchema.nullable().describe("Null for context files."),
  links: LinksSchema,
});

// ---------------------------------------------------------------------------
// Narrative
// ---------------------------------------------------------------------------

export const SectionExplanationSchema = z.object({
  why: markdown.describe("Why this code exists and what problem it solves or prevents."),
  how: markdown.describe("How it achieves that, at the level a reviewer needs. May be empty."),
  decisions: z.array(markdown).describe("Implementation decisions and the alternatives they rule out."),
  interactions: markdown.describe("How this code interacts with the rest of the system. May be empty."),
  assumptions: z.array(markdown).describe("What this code relies on being true."),
});

export const CodeSectionSchema = z.object({
  id,
  title: z.string().min(1),
  fileId: id,
  startLine: lineNumber,
  endLine: lineNumber,
  focus: z.array(LineRangeSchema).describe("The most important lines inside the section."),
  explanation: SectionExplanationSchema,
  confidence: ConfidenceSchema,
  links: LinksSchema,
});

export const ChapterSchema = z.object({
  id,
  title: z.string().min(1),
  goal: markdown.describe("What this chapter accomplishes."),
  whyHere: markdown.describe("Why this chapter appears at this point in the reading order."),
  narrative: markdown,
  connections: z.object({
    fromPrevious: markdown.describe("How this chapter builds on what came before. May be empty."),
    toNext: markdown.describe("What this chapter sets up. May be empty."),
  }),
  sections: z.array(CodeSectionSchema),
});

export const RelationshipSchema = z.object({
  fromFileId: id,
  toFileId: id,
  kind: z.enum(["imports", "calls", "implements", "extends", "tests", "configures", "data-flow", "other"]),
  description: z.string(),
});

export const ReviewIntentionSchema = z.object({
  id,
  question: z.string().min(1).describe("What the reviewer should actively verify."),
  why: markdown.describe("Why the question matters."),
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
  chapterIds: z.array(id),
  evidence: z.array(CodeRefSchema),
});

export const RiskSchema = z.object({
  id,
  title: z.string().min(1),
  description: markdown,
  severity: z.enum(["high", "medium", "low"]),
  confidence: ConfidenceSchema,
  mitigation: markdown.describe("Existing or suggested mitigation. May be empty."),
  evidence: z.array(CodeRefSchema),
});

export const TestingSchema = z.object({
  summary: markdown,
  behaviors: z.array(
    z.object({
      behavior: z.string(),
      status: z.enum(["covered", "partial", "missing", "unknown"]),
      evidence: z.array(CodeRefSchema),
    }),
  ),
  gaps: z.array(markdown),
});

export const UncertaintySchema = z.object({
  statement: markdown,
  kind: z.enum(["assumption", "unverified", "question", "context-limit"]),
  reason: markdown,
});

export const QualityCheckSchema = z.object({
  name: z.string(),
  status: z.enum(["pass", "warn", "fail"]),
  detail: z.string(),
});

// ---------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------

export const StoryDocumentSchema = z
  .object({
    schemaVersion: z.string().regex(/^1\.\d+\.\d+$/, "this player understands schema versions 1.x"),
    generator: z.object({
      name: z.string(),
      version: z.string(),
      generatedAt: z.string(),
      ai: z
        .object({
          provider: z.string(),
          model: z.string(),
          usage: z.object({
            requests: z.number().int().min(0),
            inputTokens: z.number().int().min(0),
            outputTokens: z.number().int().min(0),
            cacheReadTokens: z.number().int().min(0),
            cacheWriteTokens: z.number().int().min(0),
          }),
        })
        .nullable(),
    }),
    pullRequest: PullRequestSchema,
    overview: z.object({
      headline: z.string().min(1).describe("One-line summary of the story."),
      problem: markdown,
      solution: markdown,
      prerequisites: markdown.describe("What the reviewer should understand before reading the code."),
      keyConcepts: z.array(z.object({ term: z.string(), explanation: markdown })),
      readingGuide: markdown.describe("Why the chapters are ordered the way they are."),
    }),
    files: z.array(FileSnapshotSchema),
    chapters: z.array(ChapterSchema).min(1),
    readingOrder: z.array(id).min(1).describe("Chapter ids in the recommended reading order."),
    relationships: z.array(RelationshipSchema),
    reviewIntentions: z.array(ReviewIntentionSchema),
    risks: z.array(RiskSchema),
    testing: TestingSchema,
    uncertainties: z.array(UncertaintySchema),
    quality: z.object({
      checks: z.array(QualityCheckSchema),
    }),
  })
  .describe("PR Story document");

export type LineRange = z.infer<typeof LineRangeSchema>;
export type Links = z.infer<typeof LinksSchema>;
export type Confidence = z.infer<typeof ConfidenceSchema>;
export type CodeRef = z.infer<typeof CodeRefSchema>;
export type PullRequestInfo = z.infer<typeof PullRequestSchema>;
export type FileStatus = z.infer<typeof FileStatusSchema>;
export type SourceSegment = z.infer<typeof SourceSegmentSchema>;
export type RemovedBlock = z.infer<typeof RemovedBlockSchema>;
export type FileDiff = z.infer<typeof FileDiffSchema>;
export type FileSnapshot = z.infer<typeof FileSnapshotSchema>;
export type SectionExplanation = z.infer<typeof SectionExplanationSchema>;
export type CodeSection = z.infer<typeof CodeSectionSchema>;
export type Chapter = z.infer<typeof ChapterSchema>;
export type Relationship = z.infer<typeof RelationshipSchema>;
export type ReviewIntention = z.infer<typeof ReviewIntentionSchema>;
export type Risk = z.infer<typeof RiskSchema>;
export type Testing = z.infer<typeof TestingSchema>;
export type Uncertainty = z.infer<typeof UncertaintySchema>;
export type QualityCheck = z.infer<typeof QualityCheckSchema>;
export type StoryDocument = z.infer<typeof StoryDocumentSchema>;
