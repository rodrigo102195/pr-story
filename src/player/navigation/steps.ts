/**
 * The guided path: overview → every code section in reading order → review checklist.
 * Free navigation (file views, jumping around) never changes the path; it only marks progress.
 */
import type { StoryModel } from "../model.js";
import type { Route } from "./router.js";

export interface Step {
  key: string;
  route: Route;
  chapterIndex: number | null;
}

export function buildSteps(model: StoryModel): Step[] {
  const steps: Step[] = [{ key: "overview", route: { view: "overview" }, chapterIndex: null }];
  model.chapters.forEach((chapter, ci) => {
    if (chapter.sections.length === 0) {
      steps.push({ key: `c:${chapter.id}`, route: { view: "chapter", chapterId: chapter.id, sectionId: null }, chapterIndex: ci });
    } else {
      for (const section of chapter.sections) {
        steps.push({ key: `s:${section.id}`, route: { view: "chapter", chapterId: chapter.id, sectionId: section.id }, chapterIndex: ci });
      }
    }
  });
  steps.push({ key: "review", route: { view: "review" }, chapterIndex: null });
  return steps;
}

/** Index of the step a route corresponds to, or null for routes outside the path (file views). */
export function stepIndexForRoute(steps: Step[], model: StoryModel, route: Route): number | null {
  switch (route.view) {
    case "overview":
      return 0;
    case "review":
      return steps.length - 1;
    case "file":
      return null;
    case "chapter": {
      const chapter = model.chapters[model.chapterIndex.get(route.chapterId) ?? -1];
      if (!chapter) return null;
      const sectionId = route.sectionId && chapter.sections.some((s) => s.id === route.sectionId) ? route.sectionId : chapter.sections[0]?.id;
      const key = sectionId ? `s:${sectionId}` : `c:${chapter.id}`;
      const index = steps.findIndex((s) => s.key === key);
      return index < 0 ? null : index;
    }
  }
}

export function nextStep(steps: Step[], current: number | null, fallback: number): Step | null {
  const from = current ?? fallback;
  return steps[from + 1] ?? null;
}

export function previousStep(steps: Step[], current: number | null, fallback: number): Step | null {
  const from = current ?? fallback + 1;
  return from > 0 ? steps[from - 1] ?? null : null;
}

/** First step of the next / previous chapter, relative to the step at `current`. */
export function chapterStep(steps: Step[], model: StoryModel, current: number | null, direction: 1 | -1): Step | null {
  const step = current === null ? null : steps[current];
  const chapterIndex = step?.chapterIndex ?? (step?.key === "review" ? model.chapters.length : -1);
  const target = chapterIndex + direction;
  if (target < 0 || target >= model.chapters.length) return direction === 1 ? steps[steps.length - 1]! : steps[0]!;
  return steps.find((s) => s.chapterIndex === target) ?? null;
}

export function progress(steps: Step[], visited: ReadonlySet<string>): { visited: number; total: number; ratio: number } {
  const total = steps.length;
  const count = steps.filter((s) => visited.has(s.key)).length;
  return { visited: count, total, ratio: total === 0 ? 0 : count / total };
}
