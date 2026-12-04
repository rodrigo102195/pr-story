/**
 * Unified diff parsing. Converts the hunks of one file into the contract's diff representation:
 * added line ranges (head numbering) and removed blocks anchored to the head line they follow.
 */
import type { FileDiff, LineRange, RemovedBlock } from "../../schemas/story.js";

export interface Hunk {
  baseStart: number;
  baseLength: number;
  headStart: number;
  headLength: number;
}

export interface ParsedPatch extends FileDiff {
  hunks: Hunk[];
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parsePatch(patch: string): ParsedPatch {
  const added: number[] = [];
  const removed: RemovedBlock[] = [];
  const hunks: Hunk[] = [];
  let base = 0;
  let head = 0;
  let current: RemovedBlock | null = null;
  let inHunk = false;

  for (const raw of patch.split("\n")) {
    const header = HUNK_HEADER.exec(raw);
    if (header) {
      current = null;
      inHunk = true;
      base = Number(header[1]);
      head = Number(header[3]);
      hunks.push({
        baseStart: base,
        baseLength: header[2] === undefined ? 1 : Number(header[2]),
        headStart: head,
        headLength: header[4] === undefined ? 1 : Number(header[4]),
      });
      continue;
    }
    if (!inHunk) continue; // file headers such as ---/+++ or "diff --git"
    const marker = raw[0];
    const text = raw.slice(1);
    if (marker === "-") {
      if (!current) {
        current = { afterLine: Math.max(0, head - 1), baseStart: base, lines: [] };
        removed.push(current);
      }
      current.lines.push(text);
      base++;
    } else if (marker === "+") {
      added.push(head);
      head++;
      current = null; // a later removal starts a new block, preserving the patch's order
    } else if (marker === " ") {
      current = null;
      base++;
      head++;
    }
    // Anything else is "\ No newline at end of file" or the patch's trailing empty line.
  }
  return { added: toRanges(added), removed, hunks };
}

export function toRanges(lines: number[]): LineRange[] {
  const sorted = [...new Set(lines)].sort((a, b) => a - b);
  const ranges: LineRange[] = [];
  for (const line of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && line === last.end + 1) last.end = line;
    else ranges.push({ start: line, end: line });
  }
  return ranges;
}

/** Head line ranges touched by a patch, widened by `context` lines, for windowed embedding. */
export function changedWindows(diff: FileDiff, context: number): LineRange[] {
  const points: LineRange[] = [
    ...diff.added,
    ...diff.removed.map((b) => ({ start: Math.max(1, b.afterLine), end: Math.max(1, b.afterLine + 1) })),
  ];
  return points.map((r) => ({ start: Math.max(1, r.start - context), end: r.end + context }));
}
