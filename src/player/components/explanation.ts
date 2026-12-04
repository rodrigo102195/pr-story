/** The explanation panel: why the active code exists, its decisions, and what to verify. */
import type { CodeSection, FileSnapshot } from "../../schemas/story.js";
import { h, icon } from "../dom.js";
import { refsInFile } from "../model.js";
import type { Route } from "../navigation/router.js";
import { confidenceBadge, href, intentionCard, lineLabel, md, mdInline, pathLabel, statusBadge, type PlayerContext } from "./common.js";

function block(title: string, ...children: (HTMLElement | null)[]): HTMLElement | null {
  const content = children.filter(Boolean);
  if (content.length === 0) return null;
  return h("section", { class: "ps-panel-block" }, h("h3", { class: "ps-panel-title" }, title), ...content);
}

function list(ctx: PlayerContext, items: string[], cls = ""): HTMLElement | null {
  const nonEmpty = items.filter((i) => i.trim());
  if (nonEmpty.length === 0) return null;
  return h("ul", { class: `ps-panel-list ${cls}` }, nonEmpty.map((i) => h("li", null, mdInline(ctx.model, i))));
}

function relationshipsFor(ctx: PlayerContext, file: FileSnapshot): HTMLElement | null {
  const rels = ctx.model.story.relationships.filter((r) => r.fromFileId === file.id || r.toFileId === file.id);
  if (rels.length === 0) return null;
  return h(
    "ul",
    { class: "ps-rels" },
    rels.map((r) => {
      const outgoing = r.fromFileId === file.id;
      const other = ctx.model.files.get(outgoing ? r.toFileId : r.fromFileId);
      if (!other) return null;
      return h(
        "li",
        null,
        h("span", { class: "ps-rel-kind" }, outgoing ? `${r.kind} →` : `← ${r.kind}`),
        h("a", { href: href({ view: "file", fileId: other.id, line: null }) }, pathLabel(other.path)),
        r.description ? h("p", { class: "ps-rel-desc" }, mdInline(ctx.model, r.description)) : null,
      );
    }),
  );
}

export function renderExplanation(ctx: PlayerContext, section: CodeSection, label: string, options: { inline?: boolean } = {}): HTMLElement {
  const { model } = ctx;
  const file = model.files.get(section.fileId)!;
  const e = section.explanation;
  return h(
    "div",
    { class: "ps-explanation" },
    options.inline
      ? null
      : h(
          "header",
          { class: "ps-panel-head" },
          h("p", { class: "ps-eyebrow" }, `Explaining ${label}`),
          h("h2", { class: "ps-panel-h" }, section.title),
          h(
            "p",
            { class: "ps-panel-where" },
            statusBadge(file.status),
            h("a", { href: href({ view: "file", fileId: file.id, line: section.startLine }) }, pathLabel(file.path)),
            h("span", { class: "ps-code-lines" }, lineLabel(section.startLine, section.endLine)),
          ),
          h("div", { class: "ps-panel-badges" }, confidenceBadge(section.confidence)),
        ),
    block("Why this exists", md(model, e.why)),
    e.how.trim() ? block("How it works", md(model, e.how)) : null,
    block("Decisions", list(ctx, e.decisions)),
    e.interactions.trim() ? block("How it connects", md(model, e.interactions)) : null,
    block("Assumptions", list(ctx, e.assumptions, "ps-assumptions")),
    options.inline ? h("div", { class: "ps-panel-badges" }, confidenceBadge(section.confidence)) : null,
  );
}

export function renderPanel(ctx: PlayerContext, route: Route): HTMLElement {
  const { model } = ctx;
  const { story } = model;

  if (route.view === "chapter") {
    const chapter = model.chapters[model.chapterIndex.get(route.chapterId) ?? -1];
    if (chapter) {
      const sectionId = route.sectionId ?? chapter.sections[0]?.id;
      const entry = sectionId ? model.sections.get(sectionId) : undefined;
      const intents = model.intentionsByChapter.get(chapter.id) ?? [];
      const file = entry ? model.files.get(entry.section.fileId) : undefined;
      return h(
        "div",
        { class: "ps-panel-inner" },
        entry ? renderExplanation(ctx, entry.section, entry.label) : h("p", { class: "ps-muted" }, "This chapter has no code sections."),
        intents.length ? block("Verify while you are here", h("div", { class: "ps-intents" }, intents.map((i) => intentionCard(ctx, i, { compact: true })))) : null,
        file ? block("Related files", relationshipsFor(ctx, file)) : null,
      );
    }
  }

  if (route.view === "file") {
    const file = model.files.get(route.fileId);
    if (file) {
      const sections = model.sectionsByFile.get(file.id) ?? [];
      const refs = refsInFile(model, file.id);
      return h(
        "div",
        { class: "ps-panel-inner" },
        h(
          "header",
          { class: "ps-panel-head" },
          h("p", { class: "ps-eyebrow" }, "File"),
          h("h2", { class: "ps-panel-h ps-break" }, file.path),
          file.role ? md(model, file.role) : null,
        ),
        block(
          "Explained in",
          sections.length
            ? h(
                "ul",
                { class: "ps-panel-list ps-links" },
                sections.map((s) =>
                  h(
                    "li",
                    null,
                    h(
                      "a",
                      { href: href({ view: "chapter", chapterId: s.chapter.id, sectionId: s.section.id }) },
                      h("span", { class: "ps-code-label" }, s.label),
                      ` ${s.section.title} `,
                      h("span", { class: "ps-code-lines" }, lineLabel(s.section.startLine, s.section.endLine)),
                    ),
                  ),
                ),
              )
            : h("p", { class: "ps-muted" }, file.status === "context" ? "Referenced as context." : "No chapter explains this file. Review it directly."),
        ),
        block("Relationships", relationshipsFor(ctx, file)),
        refs.length
          ? block(
              "Referenced by checks and risks",
              h(
                "ul",
                { class: "ps-panel-list" },
                refs.map((r) => h("li", null, h("a", { href: href({ view: "file", fileId: file.id, line: r.ref.startLine }) }, lineLabel(r.ref.startLine, r.ref.endLine)), " ", mdInline(model, r.label))),
              ),
            )
          : null,
      );
    }
  }

  // Overview and review: generation notes.
  const ai = story.generator.ai;
  return h(
    "div",
    { class: "ps-panel-inner" },
    h("header", { class: "ps-panel-head" }, h("p", { class: "ps-eyebrow" }, "About this story"), h("h2", { class: "ps-panel-h" }, "How it was made")),
    h(
      "p",
      { class: "ps-muted ps-small" },
      `Generated by ${story.generator.name} ${story.generator.version}${ai ? ` with ${ai.provider} · ${ai.model}` : ""} on ${new Date(story.generator.generatedAt).toLocaleString()}. `,
      "The narrative is AI-written; the code shown is the real snapshot at ",
      h("code", null, story.pullRequest.headSha.slice(0, 7)),
      ".",
    ),
    block(
      "Quality checks",
      h(
        "ul",
        { class: "ps-quality" },
        story.quality.checks.map((c) =>
          h(
            "li",
            { class: `ps-q-${c.status}` },
            icon(c.status === "pass" ? "check" : c.status === "warn" ? "alert" : "close"),
            h("span", null, h("strong", null, c.name), mdInline(model, c.detail, "ps-q-detail")),
          ),
        ),
      ),
    ),
    ai && ai.usage.inputTokens + ai.usage.outputTokens > 0
      ? block(
          "Token usage",
          h(
            "p",
            { class: "ps-muted ps-small" },
            `${ai.usage.requests} requests · ${ai.usage.inputTokens.toLocaleString()} input · ${ai.usage.outputTokens.toLocaleString()} output · ${ai.usage.cacheReadTokens.toLocaleString()} cached`,
          ),
        )
      : null,
  );
}
