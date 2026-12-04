import type { FileSnapshot } from "../../schemas/story.js";
import { h, icon } from "../dom.js";
import { embeddedLineCount } from "../code-viewer/rows.js";
import { highlightedFile, renderCodeTable } from "../code-viewer/viewer.js";
import { externalLinks, href, md, pathLabel, statusBadge, type PlayerContext } from "./common.js";

const STATUS_TEXT: Record<FileSnapshot["status"], string> = {
  added: "Added in this pull request",
  modified: "Modified in this pull request",
  removed: "Deleted in this pull request",
  renamed: "Renamed in this pull request",
  context: "Unchanged; included as context",
};

export function renderFileView(ctx: PlayerContext, file: FileSnapshot, line: number | null): HTMLElement {
  const { model } = ctx;
  const sections = model.sectionsByFile.get(file.id) ?? [];
  const embedded = embeddedLineCount(file);

  const body =
    file.content.totalLines === 0
      ? h("div", { class: "ps-empty-state" }, icon("info"), h("p", null, "This file's content is not embedded in the story (binary, excluded from analysis, or unavailable). Open it on the code host to review it."))
      : renderCodeTable({
          file,
          rows: highlightedFile(file).rows,
          target: line,
          markers: sections.map((s) => ({
            range: { start: s.section.startLine, end: s.section.endLine },
            label: `${s.label} ${s.section.title}`,
            href: href({ view: "chapter", chapterId: s.chapter.id, sectionId: s.section.id }),
          })),
          lineHref: (n) => href({ view: "file", fileId: file.id, line: n }),
          gapLabel: (s, e) => `⋯ lines ${s}–${e} are not embedded in this story`,
        });

  return h(
    "article",
    { class: "ps-page ps-file-page" },
    h(
      "header",
      { class: "ps-file-head" },
      h("p", { class: "ps-eyebrow" }, statusBadge(file.status), h("span", null, STATUS_TEXT[file.status]), file.previousPath ? h("span", null, `from ${file.previousPath}`) : null),
      h("h1", { class: "ps-h1 ps-file-title" }, pathLabel(file.path)),
      file.role ? md(model, file.role, "ps-prose ps-lead") : null,
      h(
        "div",
        { class: "ps-file-meta" },
        file.status !== "context" ? h("span", { class: "ps-file-stats" }, h("span", { class: "ps-add" }, `+${file.stats.additions}`), h("span", { class: "ps-del" }, `−${file.stats.deletions}`)) : null,
        h("span", { class: "ps-muted" }, `${file.content.totalLines} lines${embedded < file.content.totalLines ? `, ${embedded} embedded` : ""} · ${file.language}`),
        sections.length
          ? h(
              "span",
              { class: "ps-file-chips" },
              sections.map((s) => h("a", { class: "ps-chip", href: href({ view: "chapter", chapterId: s.chapter.id, sectionId: s.section.id }), title: s.section.title }, s.label)),
            )
          : null,
        h("span", { class: "ps-code-actions" }, ...externalLinks(file.links)),
      ),
      sections.length ? h("p", { class: "ps-muted ps-small" }, h("span", { class: "ps-marker ps-marker-legend", "aria-hidden": "true" }), " marks lines explained in the story. Click a marker to read the explanation.") : null,
    ),
    h("div", { class: "ps-code-card ps-file-code" }, body),
  );
}
