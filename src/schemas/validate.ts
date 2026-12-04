/**
 * Runtime validation for StoryDocuments: structure (schema) and integrity (cross references).
 * Used by the generator before rendering, by `pr-story validate`, and by `pr-story render`.
 */
import type { z } from "zod";
import { StoryDocumentSchema, type CodeRef, type StoryDocument } from "./story.js";

export interface ValidationIssue {
  /** JSON-pointer-like location, e.g. chapters[1].sections[0].fileId */
  path: string;
  message: string;
}

export type ValidationResult =
  | { ok: true; story: StoryDocument; issues: [] }
  | { ok: false; story: null; issues: ValidationIssue[] };

export function formatPath(path: ReadonlyArray<PropertyKey>): string {
  let out = "";
  for (const part of path) {
    if (typeof part === "number") out += `[${part}]`;
    else out += out ? `.${String(part)}` : String(part);
  }
  return out || "(root)";
}

export function zodIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({ path: formatPath(issue.path), message: issue.message }));
}

/** Checks the cross references a schema cannot express. Assumes the document is structurally valid. */
export function checkIntegrity(story: StoryDocument): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });

  const files = new Map(story.files.map((f) => [f.id, f]));
  duplicates(story.files.map((f) => f.id)).forEach((d) => add("files", `duplicate file id "${d}"`));
  duplicates(story.files.map((f) => f.path)).forEach((d) => add("files", `duplicate file path "${d}"`));

  story.files.forEach((file, i) => {
    let previousEnd = 0;
    file.content.segments.forEach((segment, j) => {
      const end = segment.start + segment.lines.length - 1;
      if (segment.start <= previousEnd) add(`files[${i}].content.segments[${j}]`, "segments must be ordered and must not overlap");
      if (end > file.content.totalLines) add(`files[${i}].content.segments[${j}]`, `segment ends at line ${end} but the file has ${file.content.totalLines} lines`);
      previousEnd = end;
    });
    file.diff?.added.forEach((range, j) => {
      if (range.end < range.start || range.end > file.content.totalLines) add(`files[${i}].diff.added[${j}]`, "invalid added range");
    });
    if (file.status === "context" && file.diff) add(`files[${i}].diff`, "context files cannot carry a diff");
  });

  const checkRef = (path: string, fileId: string, start: number, end: number) => {
    const file = files.get(fileId);
    if (!file) return add(path, `unknown file id "${fileId}"`);
    if (end < start) return add(path, `line range ${start}-${end} is reversed`);
    if (end > file.content.totalLines) return add(path, `line range ${start}-${end} exceeds ${file.path} (${file.content.totalLines} lines)`);
    if (!rangeIsEmbedded(file.content.segments, start, end)) add(path, `lines ${start}-${end} of ${file.path} are not embedded in the document`);
  };
  const checkRefs = (path: string, refs: CodeRef[]) => refs.forEach((r, i) => checkRef(`${path}[${i}]`, r.fileId, r.startLine, r.endLine));

  const chapterIds = new Set(story.chapters.map((c) => c.id));
  duplicates(story.chapters.map((c) => c.id)).forEach((d) => add("chapters", `duplicate chapter id "${d}"`));
  duplicates(story.chapters.flatMap((c) => c.sections.map((s) => s.id))).forEach((d) => add("chapters", `duplicate section id "${d}"`));

  story.chapters.forEach((chapter, i) => {
    if (!chapter.narrative.trim() && chapter.sections.length === 0) add(`chapters[${i}]`, "a chapter needs a narrative or at least one code section");
    chapter.sections.forEach((section, j) => {
      const path = `chapters[${i}].sections[${j}]`;
      checkRef(path, section.fileId, section.startLine, section.endLine);
      section.focus.forEach((f, k) => {
        if (f.start < section.startLine || f.end > section.endLine || f.end < f.start) add(`${path}.focus[${k}]`, "focus range must sit inside the section range");
      });
      if (!section.explanation.why.trim()) add(`${path}.explanation.why`, "every code section must explain why it exists");
    });
  });

  const order = story.readingOrder;
  duplicates(order).forEach((d) => add("readingOrder", `chapter "${d}" appears more than once`));
  order.forEach((cid, i) => {
    if (!chapterIds.has(cid)) add(`readingOrder[${i}]`, `unknown chapter id "${cid}"`);
  });
  story.chapters.forEach((c) => {
    if (!order.includes(c.id)) add("readingOrder", `chapter "${c.id}" is missing from the reading order`);
  });

  story.relationships.forEach((r, i) => {
    if (!files.has(r.fromFileId)) add(`relationships[${i}].fromFileId`, `unknown file id "${r.fromFileId}"`);
    if (!files.has(r.toFileId)) add(`relationships[${i}].toFileId`, `unknown file id "${r.toFileId}"`);
  });

  duplicates(story.reviewIntentions.map((r) => r.id)).forEach((d) => add("reviewIntentions", `duplicate id "${d}"`));
  story.reviewIntentions.forEach((intent, i) => {
    intent.chapterIds.forEach((cid, j) => {
      if (!chapterIds.has(cid)) add(`reviewIntentions[${i}].chapterIds[${j}]`, `unknown chapter id "${cid}"`);
    });
    checkRefs(`reviewIntentions[${i}].evidence`, intent.evidence);
  });
  duplicates(story.risks.map((r) => r.id)).forEach((d) => add("risks", `duplicate id "${d}"`));
  story.risks.forEach((risk, i) => checkRefs(`risks[${i}].evidence`, risk.evidence));
  story.testing.behaviors.forEach((b, i) => checkRefs(`testing.behaviors[${i}].evidence`, b.evidence));

  return issues;
}

export function validateStoryDocument(input: unknown): ValidationResult {
  const parsed = StoryDocumentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, story: null, issues: zodIssues(parsed.error) };
  const integrity = checkIntegrity(parsed.data);
  if (integrity.length > 0) return { ok: false, story: null, issues: integrity };
  return { ok: true, story: parsed.data, issues: [] };
}

export function formatIssues(issues: ValidationIssue[], limit = 25): string {
  const lines = issues.slice(0, limit).map((i) => `  • ${i.path}: ${i.message}`);
  if (issues.length > limit) lines.push(`  … and ${issues.length - limit} more`);
  return lines.join("\n");
}

export function rangeIsEmbedded(segments: { start: number; lines: string[] }[], start: number, end: number): boolean {
  let line = start;
  for (const segment of segments) {
    const segEnd = segment.start + segment.lines.length - 1;
    if (segment.start <= line && line <= segEnd) line = segEnd + 1;
    if (line > end) return true;
  }
  return line > end;
}

function duplicates(values: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const v of values) (seen.has(v) ? dup : seen).add(v);
  return [...dup];
}
