/** Read-only indexes over a StoryDocument, built once when the player starts. */
import type { Chapter, CodeRef, CodeSection, FileSnapshot, ReviewIntention, StoryDocument } from "../schemas/story.js";

export interface SectionEntry {
  section: CodeSection;
  chapter: Chapter;
  chapterIndex: number;
  sectionIndex: number;
  /** "2.1" style label */
  label: string;
}

export interface StoryModel {
  story: StoryDocument;
  /** Chapters in reading order. */
  chapters: Chapter[];
  chapterIndex: Map<string, number>;
  files: Map<string, FileSnapshot>;
  filesByPath: Map<string, FileSnapshot>;
  sections: Map<string, SectionEntry>;
  sectionsByFile: Map<string, SectionEntry[]>;
  intentionsByChapter: Map<string, ReviewIntention[]>;
  /** Changed files first (story order of first appearance, then the rest), then context files. */
  fileOrder: FileSnapshot[];
  storageKey: string;
}

export function buildModel(story: StoryDocument): StoryModel {
  const byId = new Map(story.chapters.map((c) => [c.id, c]));
  const chapters = story.readingOrder.map((id) => byId.get(id)).filter((c): c is Chapter => Boolean(c));
  const chapterIndex = new Map(chapters.map((c, i) => [c.id, i]));
  const files = new Map(story.files.map((f) => [f.id, f]));
  const filesByPath = new Map(story.files.map((f) => [f.path, f]));

  const sections = new Map<string, SectionEntry>();
  const sectionsByFile = new Map<string, SectionEntry[]>();
  chapters.forEach((chapter, ci) =>
    chapter.sections.forEach((section, si) => {
      const entry: SectionEntry = { section, chapter, chapterIndex: ci, sectionIndex: si, label: `${ci + 1}.${si + 1}` };
      sections.set(section.id, entry);
      sectionsByFile.set(section.fileId, [...(sectionsByFile.get(section.fileId) ?? []), entry]);
    }),
  );

  const intentionsByChapter = new Map<string, ReviewIntention[]>();
  for (const intent of story.reviewIntentions) {
    for (const cid of intent.chapterIds) intentionsByChapter.set(cid, [...(intentionsByChapter.get(cid) ?? []), intent]);
  }

  const firstSeen = new Map<string, number>();
  let n = 0;
  for (const chapter of chapters) for (const s of chapter.sections) if (!firstSeen.has(s.fileId)) firstSeen.set(s.fileId, n++);
  const rank = (f: FileSnapshot) => (f.status === "context" ? 2_000_000 : 0) + (firstSeen.get(f.id) ?? 1_000_000);
  const fileOrder = [...story.files].sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path));

  const pr = story.pullRequest;
  const storageKey = `pr-story:${pr.host}/${pr.owner}/${pr.repo}#${pr.number}@${pr.headSha}`;

  return { story, chapters, chapterIndex, files, filesByPath, sections, sectionsByFile, intentionsByChapter, fileOrder, storageKey };
}

/** References (from intentions, risks, tests) that point into a file. */
export function refsInFile(model: StoryModel, fileId: string): { label: string; ref: CodeRef }[] {
  const out: { label: string; ref: CodeRef }[] = [];
  for (const i of model.story.reviewIntentions) for (const ref of i.evidence) if (ref.fileId === fileId) out.push({ label: i.question, ref });
  for (const r of model.story.risks) for (const ref of r.evidence) if (ref.fileId === fileId) out.push({ label: r.title, ref });
  return out;
}

export function fileName(path: string): { dir: string; base: string } {
  const i = path.lastIndexOf("/");
  return i < 0 ? { dir: "", base: path } : { dir: path.slice(0, i + 1), base: path.slice(i + 1) };
}
