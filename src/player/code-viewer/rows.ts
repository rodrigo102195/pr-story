/**
 * Turns a file snapshot into display rows: context, added and removed lines with both base and
 * head line numbers, plus gaps for lines that are not embedded. Pure functions, no DOM.
 */
import type { FileSnapshot, LineRange } from "../../schemas/story.js";

export interface LineRow {
  kind: "line";
  change: "ctx" | "add" | "del";
  text: string;
  /** Head line number (null for removed lines). */
  newNo: number | null;
  /** Base line number (null for added lines, or when it cannot be known). */
  oldNo: number | null;
  /** Position on the file's lineSide numbering; removed lines in head-side files use the line they follow. */
  pos: number;
  /** For removed rows: index of the removed block and line within it (to look up highlighting). */
  block?: { index: number; line: number };
}

export interface GapRow {
  kind: "gap";
  start: number;
  end: number;
}

export type Row = LineRow | GapRow;

function countBefore(ranges: LineRange[], n: number): number {
  let count = 0;
  for (const r of ranges) {
    if (r.start >= n) continue;
    count += Math.min(r.end, n - 1) - r.start + 1;
  }
  return count;
}

export function buildFileRows(file: FileSnapshot): Row[] {
  const rows: Row[] = [];
  const total = file.content.totalLines;
  let cursor = 1;

  if (file.lineSide === "base") {
    // Removed file: every embedded line is a deletion numbered on the base side.
    for (const segment of file.content.segments) {
      if (segment.start > cursor) rows.push({ kind: "gap", start: cursor, end: segment.start - 1 });
      segment.lines.forEach((text, i) => {
        const n = segment.start + i;
        const change = file.status === "removed" ? "del" : "ctx";
        rows.push({ kind: "line", change, text, newNo: null, oldNo: n, pos: n });
      });
      cursor = segment.start + segment.lines.length;
    }
    if (cursor <= total) rows.push({ kind: "gap", start: cursor, end: total });
    return rows;
  }

  const added = file.diff?.added ?? [];
  const removed = file.diff?.removed ?? [];
  const isAdded = (n: number) => added.some((r) => n >= r.start && n <= r.end);
  const blocksAfter = new Map<number, number[]>();
  removed.forEach((b, index) => blocksAfter.set(b.afterLine, [...(blocksAfter.get(b.afterLine) ?? []), index]));
  const removedBefore = (n: number) => removed.filter((b) => b.afterLine < n).reduce((sum, b) => sum + b.lines.length, 0);
  const knowsOld = file.status === "modified" || file.status === "renamed";

  const emitRemoved = (after: number) => {
    for (const index of blocksAfter.get(after) ?? []) {
      const block = removed[index]!;
      block.lines.forEach((text, line) => rows.push({ kind: "line", change: "del", text, newNo: null, oldNo: block.baseStart + line, pos: after, block: { index, line } }));
    }
  };

  for (const segment of file.content.segments) {
    if (segment.start > cursor) rows.push({ kind: "gap", start: cursor, end: segment.start - 1 });
    segment.lines.forEach((text, i) => {
      const n = segment.start + i;
      if (n === 1) emitRemoved(0);
      const add = isAdded(n);
      const oldNo = add || !knowsOld ? null : n - countBefore(added, n) + removedBefore(n);
      rows.push({ kind: "line", change: add ? "add" : "ctx", text, newNo: n, oldNo: file.status === "context" ? n : oldNo, pos: n });
      emitRemoved(n);
    });
    cursor = segment.start + segment.lines.length;
  }
  if (cursor <= total) rows.push({ kind: "gap", start: cursor, end: total });
  return rows;
}

/** Rows visible for the window [lo, hi] on the file's lineSide numbering. */
export function sliceRows(rows: Row[], lo: number, hi: number): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    if (row.kind === "gap") {
      if (row.end >= lo && row.start <= hi) out.push({ kind: "gap", start: Math.max(lo, row.start), end: Math.min(hi, row.end) });
    } else if (row.change === "del" && row.newNo === null && row.block) {
      if (row.pos >= lo - 1 && row.pos <= hi) out.push(row);
    } else if (row.pos >= lo && row.pos <= hi) {
      out.push(row);
    }
  }
  // Trim gaps at the edges: they only matter between visible lines.
  while (out[0]?.kind === "gap") out.shift();
  while (out[out.length - 1]?.kind === "gap") out.pop();
  return out;
}

/** Is the row part of the explained range [start, end]? */
export function rowInRange(row: LineRow, start: number, end: number): boolean {
  if (row.block) return row.pos >= start - 1 && row.pos < end;
  return row.pos >= start && row.pos <= end;
}

export function rowInRanges(row: LineRow, ranges: LineRange[]): boolean {
  return ranges.some((r) => rowInRange(row, r.start, r.end));
}

/** Source text of head (or base) lines start..end, for copying. Removed lines are excluded. */
export function sourceText(file: FileSnapshot, start: number, end: number): string {
  const lines: string[] = [];
  for (const segment of file.content.segments) {
    segment.lines.forEach((text, i) => {
      const n = segment.start + i;
      if (n >= start && n <= end) lines.push(text);
    });
  }
  return lines.join("\n");
}

/** Every line number of the file embedded in the document. */
export function embeddedLineCount(file: FileSnapshot): number {
  return file.content.segments.reduce((sum, s) => sum + s.lines.length, 0);
}
