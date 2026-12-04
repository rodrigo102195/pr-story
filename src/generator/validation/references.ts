/**
 * Reference checks for an AI story draft against the analyzed snapshot: every path must be in
 * the context and every line range must exist. Problems are first sent back to the AI for
 * repair; anything still wrong is then sanitized deterministically and reported.
 */
import type { DraftRef, DraftSection, StoryDraft } from "../story/stage-schemas.js";

export interface FileFacts {
  totalLines: number;
}

export type FileLookup = ReadonlyMap<string, FileFacts>;

function rangeProblem(path: string, start: number, end: number, files: FileLookup): string | null {
  const facts = files.get(path);
  if (!facts) return `"${path}" is not a file in the context`;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1) return `${path}:${start}-${end} is not a valid line range`;
  if (end < start) return `${path}:${start}-${end} is reversed`;
  if (end > facts.totalLines) return `${path}:${start}-${end} goes past the end of the file (${facts.totalLines} lines)`;
  return null;
}

/** Lists reference problems in a draft, each phrased so the AI can fix it. */
export function findReferenceIssues(draft: StoryDraft, files: FileLookup): string[] {
  const issues: string[] = [];
  const chapterIds = new Set(draft.chapters.map((c) => c.id));
  if (draft.chapters.length === 0) issues.push("the story has no chapters");

  for (const chapter of draft.chapters) {
    for (const section of chapter.sections) {
      const problem = rangeProblem(section.path, section.startLine, section.endLine, files);
      if (problem) issues.push(`section "${section.id}" in chapter "${chapter.id}": ${problem}`);
      for (const f of section.focus) {
        if (f.start < section.startLine || f.end > section.endLine || f.end < f.start) {
          issues.push(`section "${section.id}": focus ${f.start}-${f.end} is outside its range ${section.startLine}-${section.endLine}`);
        }
      }
    }
  }
  const checkRefs = (owner: string, refs: DraftRef[]) =>
    refs.forEach((r) => {
      const problem = rangeProblem(r.path, r.startLine, r.endLine, files);
      if (problem) issues.push(`${owner} evidence: ${problem}`);
    });
  draft.reviewIntentions.forEach((intent) => {
    checkRefs(`review intention "${intent.id}"`, intent.evidence);
    intent.chapterIds.filter((id) => !chapterIds.has(id)).forEach((id) => issues.push(`review intention "${intent.id}" links to unknown chapter "${id}"`));
  });
  draft.risks.forEach((risk) => checkRefs(`risk "${risk.id}"`, risk.evidence));
  draft.testing.behaviors.forEach((b, i) => checkRefs(`testing behavior #${i + 1}`, b.evidence));
  draft.relationships.forEach((r) => {
    if (!files.has(r.from)) issues.push(`relationship from unknown file "${r.from}"`);
    if (!files.has(r.to)) issues.push(`relationship to unknown file "${r.to}"`);
  });
  return issues;
}

export function slugify(value: string, fallback: string): string {
  const slug = value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
  return slug || fallback;
}

export class IdAllocator {
  private readonly used = new Set<string>();
  allocate(value: string, fallback: string): string {
    const base = slugify(value, fallback);
    let id = base;
    for (let n = 2; this.used.has(id); n++) id = `${base}-${n}`;
    this.used.add(id);
    return id;
  }
}

/**
 * Makes a draft safe to assemble: clamps ranges into the file, drops references to unknown
 * files, normalizes ids to unique slugs, and drops chapters left empty. Returns warnings.
 */
export function sanitizeDraft(input: StoryDraft, files: FileLookup): { draft: StoryDraft; warnings: string[] } {
  const draft: StoryDraft = structuredClone(input);
  const warnings: string[] = [];

  const fixRange = (path: string, start: number, end: number): { start: number; end: number } | null => {
    const facts = files.get(path);
    if (!facts || facts.totalLines === 0) return null;
    let s = Math.max(1, Math.min(Math.trunc(start) || 1, facts.totalLines));
    let e = Math.max(1, Math.min(Math.trunc(end) || s, facts.totalLines));
    if (e < s) [s, e] = [e, s];
    return { start: s, end: e };
  };

  const fixRefs = (owner: string, refs: DraftRef[]): DraftRef[] =>
    refs.flatMap((r) => {
      const range = fixRange(r.path, r.startLine, r.endLine);
      if (!range) {
        warnings.push(`Dropped ${owner} evidence pointing at ${r.path}, which is not in the analyzed snapshot.`);
        return [];
      }
      if (range.start !== r.startLine || range.end !== r.endLine) warnings.push(`Adjusted ${owner} evidence ${r.path}:${r.startLine}-${r.endLine} to ${range.start}-${range.end}.`);
      return [{ ...r, startLine: range.start, endLine: range.end }];
    });

  const chapterIds = new IdAllocator();
  const sectionIds = new IdAllocator();
  const chapterIdMap = new Map<string, string>();

  draft.chapters = draft.chapters.flatMap((chapter, ci) => {
    const sections: DraftSection[] = chapter.sections.flatMap((section) => {
      const range = fixRange(section.path, section.startLine, section.endLine);
      if (!range) {
        warnings.push(`Dropped section "${section.title}": ${section.path} is not in the analyzed snapshot.`);
        return [];
      }
      if (range.start !== section.startLine || range.end !== section.endLine) {
        warnings.push(`Adjusted section "${section.title}" from ${section.path}:${section.startLine}-${section.endLine} to ${range.start}-${range.end}.`);
      }
      const focus = section.focus
        .map((f) => ({ start: Math.max(range.start, Math.min(f.start, f.end)), end: Math.min(range.end, Math.max(f.start, f.end)) }))
        .filter((f) => f.start <= f.end);
      return [{ ...section, id: sectionIds.allocate(section.id || section.title, `section-${ci + 1}`), startLine: range.start, endLine: range.end, focus }];
    });
    if (sections.length === 0 && !chapter.narrative.trim()) {
      warnings.push(`Dropped chapter "${chapter.title}": nothing left to show.`);
      return [];
    }
    const id = chapterIds.allocate(chapter.id || chapter.title, `chapter-${ci + 1}`);
    chapterIdMap.set(chapter.id, id);
    return [{ ...chapter, id, sections }];
  });

  const intentIds = new IdAllocator();
  draft.reviewIntentions = draft.reviewIntentions.map((intent, i) => ({
    ...intent,
    id: intentIds.allocate(intent.id || intent.question, `check-${i + 1}`),
    chapterIds: intent.chapterIds.map((c) => chapterIdMap.get(c)).filter((c): c is string => Boolean(c)),
    evidence: fixRefs(`review intention "${intent.id}"`, intent.evidence),
  }));
  const riskIds = new IdAllocator();
  draft.risks = draft.risks.map((risk, i) => ({
    ...risk,
    id: riskIds.allocate(risk.id || risk.title, `risk-${i + 1}`),
    evidence: fixRefs(`risk "${risk.id}"`, risk.evidence),
  }));
  draft.testing.behaviors = draft.testing.behaviors.map((b, i) => ({ ...b, evidence: fixRefs(`testing behavior #${i + 1}`, b.evidence) }));
  draft.relationships = draft.relationships.filter((r) => {
    const ok = files.has(r.from) && files.has(r.to);
    if (!ok) warnings.push(`Dropped relationship ${r.from} → ${r.to}: a file is not in the analyzed snapshot.`);
    return ok;
  });
  return { draft, warnings };
}
