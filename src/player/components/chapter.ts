import type { Chapter, CodeSection } from "../../schemas/story.js";
import { copyText, h, icon } from "../dom.js";
import { sliceRows, sourceText } from "../code-viewer/rows.js";
import { highlightedFile, renderCodeTable } from "../code-viewer/viewer.js";
import { renderExplanation } from "./explanation.js";
import { externalLinks, href, lineLabel, md, mdInline, pathLabel, statusBadge, type PlayerContext } from "./common.js";

const CONTEXT_LINES = 3;
const EXPAND_STEP = 15;
const expanded = new Map<string, { above: number; below: number }>();

export function renderCodeSection(ctx: PlayerContext, section: CodeSection): HTMLElement {
  const file = ctx.model.files.get(section.fileId)!;
  const extra = expanded.get(section.id) ?? { above: 0, below: 0 };
  const total = file.content.totalLines;
  const lo = Math.max(1, section.startLine - CONTEXT_LINES - extra.above);
  const hi = Math.min(total, section.endLine + CONTEXT_LINES + extra.below);
  const rows = sliceRows(highlightedFile(file).rows, lo, hi);

  const wrap = h("div", { class: "ps-code-wrap" });
  const rerender = () => wrap.replaceWith(renderCodeSection(ctx, section));
  const expandButton = (direction: "above" | "below") =>
    h(
      "button",
      {
        class: "ps-expand",
        type: "button",
        onclick: () => {
          const current = expanded.get(section.id) ?? { above: 0, below: 0 };
          expanded.set(section.id, { ...current, [direction]: current[direction] + EXPAND_STEP });
          rerender();
        },
      },
      icon(direction === "above" ? "expandUp" : "expandDown"),
      direction === "above" ? `Show ${Math.min(EXPAND_STEP, lo - 1)} more lines above` : `Show ${Math.min(EXPAND_STEP, total - hi)} more lines below`,
    );

  if (lo > 1) wrap.appendChild(expandButton("above"));
  wrap.appendChild(
    renderCodeTable({
      file,
      rows,
      range: { start: section.startLine, end: section.endLine },
      focus: section.focus,
      lineHref: (line) => href({ view: "file", fileId: file.id, line }),
      gapLabel: (s, e) => `⋯ lines ${s}–${e} are not embedded in this story`,
    }),
  );
  if (hi < total) wrap.appendChild(expandButton("below"));
  return wrap;
}

export function renderSectionCard(ctx: PlayerContext, chapter: Chapter, section: CodeSection, label: string, active: boolean): HTMLElement {
  const file = ctx.model.files.get(section.fileId)!;
  const copyButton = h("button", { class: "ps-btn ps-btn-ghost", type: "button", title: "Copy these lines (c)" }, icon("copy"), h("span", { class: "ps-btn-text" }, "Copy"));
  copyButton.addEventListener("click", async (event) => {
    event.stopPropagation();
    const ok = await copyText(sourceText(file, section.startLine, section.endLine));
    const text = copyButton.querySelector(".ps-btn-text");
    if (text) {
      text.textContent = ok ? "Copied" : "Copy failed";
      setTimeout(() => (text.textContent = "Copy"), 1600);
    }
  });

  const card = h(
    "section",
    {
      class: `ps-code-card${active ? " is-active" : ""}`,
      id: `section-${section.id}`,
      "data-section": section.id,
      "aria-label": `${label} ${section.title}`,
      tabindex: "-1",
    },
    h(
      "header",
      { class: "ps-code-head" },
      h(
        "a",
        { class: "ps-code-title", href: href({ view: "chapter", chapterId: chapter.id, sectionId: section.id }) },
        h("span", { class: "ps-code-label" }, label),
        h("span", null, section.title),
      ),
      h(
        "div",
        { class: "ps-code-file" },
        statusBadge(file.status),
        h("a", { class: "ps-code-path", href: href({ view: "file", fileId: file.id, line: section.startLine }), title: "Open the whole file" }, pathLabel(file.path)),
        h("span", { class: "ps-code-lines" }, lineLabel(section.startLine, section.endLine)),
        h("span", { class: "ps-code-actions" }, copyButton, ...externalLinks(section.links)),
      ),
    ),
    renderCodeSection(ctx, section),
    // Shown inline on narrow screens, where the explanation panel is hidden.
    h("div", { class: "ps-inline-explanation" }, renderExplanation(ctx, section, label, { inline: true })),
  );
  card.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("a, button, input, label, summary")) return;
    if (!card.classList.contains("is-active")) ctx.navigate({ view: "chapter", chapterId: chapter.id, sectionId: section.id });
  });
  return card;
}

export function renderChapter(ctx: PlayerContext, chapter: Chapter, activeSectionId: string | null): HTMLElement {
  const { model } = ctx;
  const index = model.chapterIndex.get(chapter.id) ?? 0;
  const next = model.chapters[index + 1];
  const prev = model.chapters[index - 1];
  const active = activeSectionId ?? chapter.sections[0]?.id ?? null;

  return h(
    "article",
    { class: "ps-page ps-chapter-page", "data-chapter": chapter.id },
    h(
      "header",
      { class: "ps-chapter-head" },
      h("p", { class: "ps-eyebrow" }, h("span", null, `Chapter ${index + 1} of ${model.chapters.length}`)),
      h("h1", { class: "ps-h1" }, chapter.title),
      chapter.goal.trim() ? h("p", { class: "ps-lead" }, mdInline(model, chapter.goal)) : null,
    ),
    chapter.whyHere.trim() || chapter.connections.fromPrevious.trim()
      ? h(
          "aside",
          { class: "ps-callout" },
          h("p", { class: "ps-callout-title" }, icon("book"), "Why this comes now"),
          chapter.whyHere.trim() ? md(model, chapter.whyHere) : null,
          chapter.connections.fromPrevious.trim() && prev
            ? h("div", { class: "ps-callout-from" }, h("span", { class: "ps-muted" }, `Building on “${prev.title}”: `), mdInline(model, chapter.connections.fromPrevious))
            : null,
        )
      : null,
    chapter.narrative.trim() ? md(model, chapter.narrative, "ps-prose ps-narrative") : null,
    h(
      "div",
      { class: "ps-code-sections" },
      chapter.sections.map((s, si) => renderSectionCard(ctx, chapter, s, `${index + 1}.${si + 1}`, s.id === active)),
    ),
    h(
      "footer",
      { class: "ps-chapter-foot" },
      chapter.connections.toNext.trim() ? md(model, chapter.connections.toNext, "ps-prose ps-to-next") : null,
      h(
        "div",
        { class: "ps-chapter-nav" },
        prev
          ? h("a", { class: "ps-btn", href: href({ view: "chapter", chapterId: prev.id, sectionId: null }) }, icon("prev"), h("span", null, h("small", null, "Previous chapter"), prev.title))
          : h("a", { class: "ps-btn", href: href({ view: "overview" }) }, icon("prev"), h("span", null, h("small", null, "Back to"), "Overview")),
        next
          ? h("a", { class: "ps-btn ps-btn-primary", href: href({ view: "chapter", chapterId: next.id, sectionId: null }) }, h("span", null, h("small", null, "Next chapter"), next.title), icon("next"))
          : h("a", { class: "ps-btn ps-btn-primary", href: href({ view: "review" }) }, h("span", null, h("small", null, "Finish with"), "Review checklist"), icon("next")),
      ),
    ),
  );
}
