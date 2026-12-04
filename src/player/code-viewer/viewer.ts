/** Renders code rows as an accessible table with diff markers, line numbers and range highlighting. */
import type { FileSnapshot, LineRange } from "../../schemas/story.js";
import { escapeHtml, h } from "../dom.js";
import { highlightLines } from "./highlight.js";
import { buildFileRows, rowInRange, rowInRanges, type LineRow, type Row } from "./rows.js";

interface HighlightedFile {
  rows: Row[];
  lineHtml: Map<number, string>;
  removedHtml: string[][];
}

const cache = new Map<string, HighlightedFile>();

export function highlightedFile(file: FileSnapshot): HighlightedFile {
  let entry = cache.get(file.id);
  if (!entry) {
    const lineHtml = new Map<number, string>();
    for (const segment of file.content.segments) {
      highlightLines(segment.lines, file.language).forEach((htmlText, i) => lineHtml.set(segment.start + i, htmlText));
    }
    const removedHtml = (file.diff?.removed ?? []).map((block) => highlightLines(block.lines, file.language));
    entry = { rows: buildFileRows(file), lineHtml, removedHtml };
    cache.set(file.id, entry);
  }
  return entry;
}

export interface CodeTableOptions {
  file: FileSnapshot;
  rows: Row[];
  /** The explained range, highlighted; rows outside it are dimmed. */
  range?: LineRange | null;
  focus?: LineRange[];
  /** Line to emphasize (file view deep links). */
  target?: number | null;
  /** Markers in the gutter for lines explained by story sections (file view). */
  markers?: { range: LineRange; label: string; href: string }[];
  lineHref?: (line: number) => string | null;
  gapLabel?: (start: number, end: number) => string;
}

function rowHtml(file: FileSnapshot, entry: HighlightedFile, row: LineRow): string {
  if (row.block) return entry.removedHtml[row.block.index]?.[row.block.line] ?? escapeHtml(row.text);
  return entry.lineHtml.get(row.pos) ?? escapeHtml(row.text);
}

export function renderCodeTable(options: CodeTableOptions): HTMLElement {
  const { file, rows } = options;
  const entry = highlightedFile(file);
  const showOld = file.lineSide === "base" || file.status === "modified" || file.status === "renamed";
  const showNew = file.lineSide === "head";
  const tbody = h("tbody");

  for (const row of rows) {
    if (row.kind === "gap") {
      const count = row.end - row.start + 1;
      tbody.appendChild(
        h(
          "tr",
          { class: "ps-gap" },
          h("td", { colspan: (showOld ? 1 : 0) + (showNew ? 1 : 0) + 2, class: "ps-gap-cell" }, options.gapLabel?.(row.start, row.end) ?? `⋯ ${count} line${count === 1 ? "" : "s"} not shown`),
        ),
      );
      continue;
    }
    const classes = ["ps-line", `is-${row.change}`];
    if (options.range) classes.push(rowInRange(row, options.range.start, options.range.end) ? "in-range" : "is-dim");
    if (options.focus?.length && rowInRanges(row, options.focus)) classes.push("is-focus");
    if (options.target && row.pos === options.target && !row.block) classes.push("is-target");

    const marker = options.markers?.find((m) => !row.block && row.pos >= m.range.start && row.pos <= m.range.end);
    const lineNo = row.block ? null : row.pos;
    const href = lineNo !== null ? options.lineHref?.(lineNo) ?? null : null;
    const numberCell = (n: number | null, kind: string) =>
      h("td", { class: `ps-num ps-num-${kind}`, "data-line": n ?? "" }, n === null ? "" : href && ((kind === "new" && showNew) || (!showNew && kind === "old")) ? h("a", { href, tabindex: "-1" }, String(n)) : String(n));

    const tr = h("tr", { class: classes.join(" "), "data-pos": row.pos, id: !row.block && options.target !== undefined ? `L${row.pos}` : null });
    if (showOld) tr.appendChild(numberCell(row.oldNo, "old"));
    if (showNew) tr.appendChild(numberCell(row.newNo, "new"));
    tr.appendChild(
      h(
        "td",
        { class: "ps-mark", "aria-label": row.change === "add" ? "added" : row.change === "del" ? "removed" : null },
        marker ? h("a", { class: "ps-marker", href: marker.href, title: marker.label, "aria-label": marker.label }) : row.change === "add" ? "+" : row.change === "del" ? "−" : "",
      ),
    );
    const code = h("td", { class: "ps-code" });
    code.innerHTML = rowHtml(file, entry, row) || " ";
    tr.appendChild(code);
    tbody.appendChild(tr);
  }

  return h(
    "div",
    { class: `ps-code-scroll${showOld && showNew ? " has-two-gutters" : ""}` },
    h("table", { class: "ps-code-table", "data-language": file.language }, tbody),
  );
}
