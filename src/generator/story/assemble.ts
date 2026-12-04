/**
 * Assembly: AI content + repository snapshot -> StoryDocument.
 *
 * Code, diffs, line counts and links come from the snapshot, never from the model.
 */
import { createHash } from "node:crypto";
import type { AnalysisContext, ContextFile } from "../context/builder.js";
import { splitLines } from "../context/builder.js";
import { changedWindows } from "../github/patch.js";
import { IdAllocator } from "../validation/references.js";
import type { DraftRef, StoryDraft } from "./stage-schemas.js";
import {
  STORY_SCHEMA_VERSION,
  type CodeRef,
  type FileSnapshot,
  type LineRange,
  type Links,
  type PullRequestInfo,
  type QualityCheck,
  type SourceSegment,
  type StoryDocument,
  type Uncertainty,
} from "../../schemas/story.js";
import type { TokenUsage } from "../ai/provider.js";

export interface AssembleInput {
  ctx: AnalysisContext;
  draft: StoryDraft;
  generator: { name: string; version: string; generatedAt: string };
  ai: { provider: string; model: string; usage: TokenUsage } | null;
  quality: QualityCheck[];
  maxEmbeddedFileLines: number;
}

const WINDOW_PADDING = 20;

export function assembleStory(input: AssembleInput): StoryDocument {
  const { ctx, draft } = input;
  const pr = ctx.pr.info;

  // Which files does the story reference, and where?
  const referenced = new Map<string, LineRange[]>();
  const note = (path: string, start: number, end: number) => referenced.set(path, [...(referenced.get(path) ?? []), { start, end }]);
  draft.chapters.forEach((c) => c.sections.forEach((s) => note(s.path, s.startLine, s.endLine)));
  const allRefs: DraftRef[] = [
    ...draft.reviewIntentions.flatMap((r) => r.evidence),
    ...draft.risks.flatMap((r) => r.evidence),
    ...draft.testing.behaviors.flatMap((b) => b.evidence),
  ];
  allRefs.forEach((r) => note(r.path, r.startLine, r.endLine));
  const relationshipPaths = new Set(draft.relationships.flatMap((r) => [r.from, r.to]));

  const roles = new Map(draft.fileRoles.map((r) => [r.path, r.role]));
  const ids = new IdAllocator();
  const files: FileSnapshot[] = [];
  const idByPath = new Map<string, string>();

  const include = (file: ContextFile) => {
    const id = ids.allocate(file.path, "file");
    idByPath.set(file.path, id);
    files.push(snapshot(file, id, pr, roles.get(file.path), referenced.get(file.path) ?? [], input.maxEmbeddedFileLines));
  };
  ctx.changed.forEach(include);
  ctx.related.filter((f) => referenced.has(f.path) || relationshipPaths.has(f.path)).forEach(include);

  const fileById = new Map(files.map((f) => [f.id, f]));
  const toRef = (r: DraftRef): CodeRef => {
    const fileId = idByPath.get(r.path)!;
    return { fileId, startLine: r.startLine, endLine: r.endLine, note: r.note, links: lineLinks(pr, fileById.get(fileId)!, r.startLine, r.endLine) };
  };

  const chapters = draft.chapters.map((c) => ({
    id: c.id,
    title: c.title,
    goal: c.goal,
    whyHere: c.whyHere,
    narrative: c.narrative,
    connections: { fromPrevious: c.fromPrevious, toNext: c.toNext },
    sections: c.sections.map((s) => {
      const fileId = idByPath.get(s.path)!;
      return {
        id: s.id,
        title: s.title,
        fileId,
        startLine: s.startLine,
        endLine: s.endLine,
        focus: s.focus,
        explanation: { why: s.why, how: s.how, decisions: s.decisions, interactions: s.interactions, assumptions: s.assumptions },
        confidence: s.confidence,
        links: lineLinks(pr, fileById.get(fileId)!, s.startLine, s.endLine),
      };
    }),
  }));

  const uncertainties: Uncertainty[] = [
    ...draft.uncertainties,
    ...ctx.omissions.map((o) => ({ statement: o, kind: "context-limit" as const, reason: "Recorded by the generator while building the analysis context." })),
  ];

  return {
    schemaVersion: STORY_SCHEMA_VERSION,
    generator: { ...input.generator, ai: input.ai },
    pullRequest: pr,
    overview: {
      headline: draft.headline,
      problem: draft.problem,
      solution: draft.solution,
      prerequisites: draft.prerequisites,
      keyConcepts: draft.keyConcepts,
      readingGuide: draft.readingGuide,
    },
    files,
    chapters,
    readingOrder: chapters.map((c) => c.id),
    relationships: draft.relationships.map((r) => ({ fromFileId: idByPath.get(r.from)!, toFileId: idByPath.get(r.to)!, kind: r.kind, description: r.description })),
    reviewIntentions: draft.reviewIntentions.map((r) => ({ ...r, evidence: r.evidence.map(toRef) })),
    risks: draft.risks.map((r) => ({ ...r, evidence: r.evidence.map(toRef) })),
    testing: { summary: draft.testing.summary, behaviors: draft.testing.behaviors.map((b) => ({ ...b, evidence: b.evidence.map(toRef) })), gaps: draft.testing.gaps },
    uncertainties,
    quality: { checks: input.quality },
  };
}

function snapshot(file: ContextFile, id: string, pr: PullRequestInfo, role: string | undefined, refs: LineRange[], maxLines: number): FileSnapshot {
  const lines = file.content === null ? [] : splitLines(file.content);
  const isContext = file.status === "context";
  const diff = isContext ? null : file.diff ? { added: file.diff.added, removed: file.diff.removed } : { added: [], removed: [] };
  let segments: SourceSegment[];
  if (lines.length === 0) segments = [];
  else if (lines.length <= maxLines) segments = [{ start: 1, lines }];
  else {
    const windows = [...refs.map((r) => pad(r, WINDOW_PADDING)), ...(diff && file.status !== "removed" ? changedWindows(diff, 5) : [])];
    segments = mergeRanges(windows, lines.length).map((r) => ({ start: r.start, lines: lines.slice(r.start - 1, r.end) }));
  }
  const snap: FileSnapshot = {
    id,
    path: file.path,
    previousPath: file.previousPath,
    status: file.status,
    language: file.language,
    role: role ?? (file.excluded ? "Listed for completeness; not analyzed (matches an exclude pattern)." : isContext ? file.reason : ""),
    isTest: file.isTest,
    stats: { additions: file.additions, deletions: file.deletions },
    lineSide: file.status === "removed" ? "base" : "head",
    content: { totalLines: lines.length, segments },
    diff,
    links: { source: null, diff: null },
  };
  snap.links = fileLinks(pr, snap);
  return snap;
}

function pad(r: LineRange, n: number): LineRange {
  return { start: Math.max(1, r.start - n), end: r.end + n };
}

export function mergeRanges(ranges: LineRange[], max: number): LineRange[] {
  const sorted = ranges
    .map((r) => ({ start: Math.max(1, r.start), end: Math.min(max, r.end) }))
    .filter((r) => r.start <= r.end)
    .sort((a, b) => a.start - b.start);
  const out: LineRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 1) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

// --- Links ------------------------------------------------------------------

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export function diffAnchor(path: string): string {
  return `diff-${createHash("sha256").update(path).digest("hex")}`;
}

function fileLinks(pr: PullRequestInfo, file: FileSnapshot): Links {
  const sha = file.lineSide === "base" ? pr.baseSha : pr.headSha;
  const source = `https://${pr.host}/${pr.owner}/${pr.repo}/blob/${sha}/${encodePath(file.path)}`;
  const diff = file.status === "context" ? null : `${pr.url}/files#${diffAnchor(file.path)}`;
  return { source, diff };
}

export function lineLinks(pr: PullRequestInfo, file: FileSnapshot, start: number, end: number): Links {
  const base = fileLinks(pr, file);
  const side = file.lineSide === "base" ? "L" : "R";
  return {
    source: `${base.source}#L${start}${end > start ? `-L${end}` : ""}`,
    diff: base.diff ? `${base.diff}${side}${start}${end > start ? `-${side}${end}` : ""}` : null,
  };
}
