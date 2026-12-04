import type { CodeRef, Confidence, FileSnapshot, Links, ReviewIntention } from "../../schemas/story.js";
import { h, html, icon } from "../dom.js";
import { renderMarkdown } from "../markdown.js";
import { fileName, type StoryModel } from "../model.js";
import type { Route } from "../navigation/router.js";
import { formatRoute } from "../navigation/router.js";
import type { ProgressStore } from "../state.js";

export interface PlayerContext {
  model: StoryModel;
  progress: ProgressStore;
  navigate(route: Route): void;
  /** Re-renders the current view (after progress resets, for example). */
  refresh(): void;
}

export function href(route: Route): string {
  return formatRoute(route);
}

/** Inline code that names a file in the story links to that file's view. */
export function resolveCode(model: StoryModel, code: string): string | null {
  const clean = code.replace(/:(\d+)(?:-\d+)?$/, "");
  const file = model.filesByPath.get(clean);
  if (!file) return null;
  const line = /:(\d+)/.exec(code);
  return href({ view: "file", fileId: file.id, line: line ? Number(line[1]) : null });
}

export function md(model: StoryModel, text: string, className = "ps-prose"): HTMLElement {
  return html("div", className, renderMarkdown(text, { resolveCode: (c) => resolveCode(model, c) }));
}

export function mdInline(model: StoryModel, text: string, className = ""): HTMLElement {
  const rendered = renderMarkdown(text, { resolveCode: (c) => resolveCode(model, c) }).replace(/^<p>([\s\S]*)<\/p>$/, "$1");
  return html("span", className, rendered);
}

const STATUS_LABEL: Record<FileSnapshot["status"], [string, string]> = {
  added: ["A", "Added"],
  modified: ["M", "Modified"],
  removed: ["D", "Deleted"],
  renamed: ["R", "Renamed"],
  context: ["·", "Unchanged, for context"],
};

export function statusBadge(status: FileSnapshot["status"]): HTMLElement {
  const [letter, label] = STATUS_LABEL[status];
  return h("span", { class: `ps-status ps-status-${status}`, title: label, "aria-label": label }, letter);
}

export function confidenceBadge(confidence: Confidence): HTMLElement {
  const label = { verified: "Verified in code", inferred: "Inferred", uncertain: "Uncertain" }[confidence];
  const title = {
    verified: "Directly supported by the code in this story.",
    inferred: "A reasonable reading of the code that the code does not prove.",
    uncertain: "The generator could not establish this. Check it yourself.",
  }[confidence];
  return h("span", { class: `ps-pill ps-conf-${confidence}`, title }, label);
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function levelPill(kind: "priority" | "severity", level: "high" | "medium" | "low"): HTMLElement {
  return h("span", { class: `ps-pill ps-level-${level}` }, `${capitalize(level)} ${kind}`);
}

export function pathLabel(path: string): HTMLElement {
  const { dir, base } = fileName(path);
  return h("span", { class: "ps-path", title: path }, dir ? h("span", { class: "ps-path-dir" }, dir) : null, h("span", { class: "ps-path-base" }, base));
}

export function lineLabel(start: number, end: number): string {
  return start === end ? `L${start}` : `L${start}–${end}`;
}

export function externalLinks(links: Links, compact = false): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (links.source) {
    out.push(h("a", { class: "ps-btn ps-btn-ghost", href: links.source, target: "_blank", rel: "noopener noreferrer", title: "Open the source on the code host" }, icon("external"), compact ? null : "Source"));
  }
  if (links.diff) {
    out.push(h("a", { class: "ps-btn ps-btn-ghost", href: links.diff, target: "_blank", rel: "noopener noreferrer", title: "Open these lines in the pull request diff" }, icon("diff"), compact ? null : "Diff"));
  }
  return out;
}

export function refLink(ctx: PlayerContext, ref: CodeRef): HTMLElement {
  const file = ctx.model.files.get(ref.fileId);
  if (!file) return h("span", null, "(unknown file)");
  return h(
    "li",
    { class: "ps-ref" },
    h(
      "a",
      { class: "ps-ref-link", href: href({ view: "file", fileId: file.id, line: ref.startLine }) },
      icon("file"),
      pathLabel(file.path),
      h("span", { class: "ps-ref-lines" }, lineLabel(ref.startLine, ref.endLine)),
    ),
    ref.note ? h("span", { class: "ps-ref-note" }, mdInline(ctx.model, ref.note)) : null,
    ...externalLinks(ref.links, true),
  );
}

export function refList(ctx: PlayerContext, refs: CodeRef[]): HTMLElement | null {
  if (refs.length === 0) return null;
  return h("ul", { class: "ps-refs" }, refs.map((r) => refLink(ctx, r)));
}

export function intentionCard(ctx: PlayerContext, intent: ReviewIntention, options: { compact?: boolean } = {}): HTMLElement {
  const checked = ctx.progress.checked.has(intent.id);
  const box = h("input", { type: "checkbox", class: "ps-check", id: `check-${intent.id}-${options.compact ? "c" : "f"}`, "data-intention": intent.id }) as HTMLInputElement;
  box.checked = checked;
  box.addEventListener("change", () => ctx.progress.toggleCheck(intent.id, box.checked));
  const chapters = intent.chapterIds
    .map((id) => ctx.model.chapters[ctx.model.chapterIndex.get(id) ?? -1])
    .filter((c): c is NonNullable<typeof c> => Boolean(c));
  return h(
    "article",
    { class: `ps-intent${checked ? " is-checked" : ""}${options.compact ? " is-compact" : ""}`, "data-intention": intent.id },
    h(
      "div",
      { class: "ps-intent-head" },
      box,
      h("label", { for: box.id, class: "ps-intent-q" }, mdInline(ctx.model, intent.question)),
    ),
    h(
      "div",
      { class: "ps-intent-body" },
      h("div", { class: "ps-intent-meta" }, levelPill("priority", intent.priority), h("span", { class: "ps-pill ps-pill-muted" }, capitalize(intent.category.replace("-", " ")))),
      md(ctx.model, intent.why, "ps-prose ps-intent-why"),
      options.compact ? null : refList(ctx, intent.evidence),
      !options.compact && chapters.length
        ? h(
            "p",
            { class: "ps-intent-chapters" },
            "Discussed in ",
            ...chapters.flatMap((c, i) => [i > 0 ? ", " : "", h("a", { href: href({ view: "chapter", chapterId: c.id, sectionId: null }) }, c.title)]),
          )
        : null,
    ),
  );
}

export function sectionHeading(text: string, iconName?: string): HTMLElement {
  return h("h2", { class: "ps-h2" }, iconName ? icon(iconName) : null, text);
}
