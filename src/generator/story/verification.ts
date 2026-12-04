/** Applies fact-check findings to a draft with a small, explicit set of operations. */
import type { StoryDraft, VerificationFinding } from "./stage-schemas.js";

export interface VerificationOutcome {
  draft: StoryDraft;
  applied: string[];
  skipped: string[];
}

export function applyVerification(input: StoryDraft, findings: VerificationFinding[]): VerificationOutcome {
  const draft: StoryDraft = structuredClone(input);
  const applied: string[] = [];
  const skipped: string[] = [];
  const note = (f: VerificationFinding) => `Fact-check: ${f.issue}`;

  for (const f of findings) {
    const label = `${f.target} "${f.id}"`;
    let done = false;

    if (f.target === "section") {
      for (const chapter of draft.chapters) {
        const index = chapter.sections.findIndex((s) => s.id === f.id);
        if (index < 0) continue;
        const section = chapter.sections[index]!;
        if (f.action === "remove") {
          chapter.sections.splice(index, 1);
          done = true;
        } else if (f.action === "rewrite" && f.replacement.trim() && (f.field === "why" || f.field === "how" || f.field === "interactions")) {
          section[f.field] = f.replacement;
          done = true;
        } else if (f.action === "mark-uncertain" || f.action === "rewrite") {
          section.confidence = "uncertain";
          section.assumptions.push(note(f));
          done = true;
        }
      }
    } else if (f.target === "chapter") {
      const index = draft.chapters.findIndex((c) => c.id === f.id);
      const chapter = draft.chapters[index];
      if (chapter) {
        if (f.action === "remove") {
          draft.chapters.splice(index, 1);
          done = true;
        } else if (f.action === "rewrite" && f.replacement.trim() && (f.field === "narrative" || f.field === "goal")) {
          chapter[f.field] = f.replacement;
          done = true;
        } else {
          chapter.narrative += `\n\n> **Unverified:** ${f.issue}`;
          done = true;
        }
      }
    } else if (f.target === "risk") {
      const index = draft.risks.findIndex((r) => r.id === f.id);
      const risk = draft.risks[index];
      if (risk) {
        if (f.action === "remove") draft.risks.splice(index, 1);
        else if (f.action === "rewrite" && f.replacement.trim() && f.field === "description") risk.description = f.replacement;
        else {
          risk.confidence = "uncertain";
          risk.description += `\n\n_${note(f)}_`;
        }
        done = true;
      }
    } else if (f.target === "intention") {
      const index = draft.reviewIntentions.findIndex((r) => r.id === f.id);
      const intent = draft.reviewIntentions[index];
      if (intent) {
        if (f.action === "remove") draft.reviewIntentions.splice(index, 1);
        else if (f.action === "rewrite" && f.replacement.trim() && (f.field === "question" || f.field === "why")) intent[f.field] = f.replacement;
        else intent.why += `\n\n_${note(f)}_`;
        done = true;
      }
    }

    (done ? applied : skipped).push(`${label}: ${f.action}${f.field !== "none" ? ` ${f.field}` : ""} — ${f.issue}`);
  }
  return { draft, applied, skipped };
}
