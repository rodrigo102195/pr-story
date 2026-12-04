/**
 * Builds the analysis context: everything the AI is allowed to know about the pull request,
 * within a token budget. The same context is reused, unchanged, by every AI stage so the
 * provider can cache it.
 */
import { posix } from "node:path";
import type { Config } from "../../config/config.js";
import type { ChangeStatus, PullRequestData, PullRequestSource } from "../github/types.js";
import { parsePatch, toRanges, type ParsedPatch } from "../github/patch.js";
import type { Logger } from "../logger.js";
import { matchesAny } from "./glob.js";
import { isTestPath, languageForPath } from "./languages.js";
import { extractImports, findTestCounterparts, resolveImport } from "./related.js";

export interface ContextFile {
  path: string;
  previousPath: string | null;
  status: ChangeStatus | "context";
  language: string;
  isTest: boolean;
  additions: number;
  deletions: number;
  /** Head content (base content for removed files). Null when unavailable. */
  content: string | null;
  diff: ParsedPatch | null;
  /** Changed files matching an exclude pattern are listed, not analyzed. */
  excluded: boolean;
  /** For related files: why it was included. */
  reason: string;
  /** Set when the prompt shows only windows around the changes. */
  windowed: boolean;
}

export interface AnalysisContext {
  pr: PullRequestData;
  changed: ContextFile[];
  related: ContextFile[];
  repoMap: string[];
  repoMapOmitted: number;
  /** Human-readable notes about what was left out; surfaced to the AI and to reviewers. */
  omissions: string[];
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

export async function buildContext(source: PullRequestSource, pr: PullRequestData, config: Config, logger: Logger): Promise<AnalysisContext> {
  const { analysis } = config;
  const omissions: string[] = [];

  const changed: ContextFile[] = await Promise.all(
    pr.files.map(async (file) => {
      const excluded = matchesAny(file.path, analysis.exclude) || (!analysis.includeTests && isTestPath(file.path));
      const side = file.status === "removed" ? "base" : "head";
      const content = excluded ? null : await source.readFile(file.path, side);
      let diff = file.patch ? parsePatch(file.patch) : null;
      if (!diff && file.status === "added" && content !== null) {
        diff = { added: toRanges(splitLines(content).map((_, i) => i + 1)), removed: [], hunks: [] };
      }
      if (!excluded && !file.patch && file.status !== "removed" && file.status !== "added") {
        omissions.push(`The code host did not provide a diff for ${file.path} (binary or too large); changed lines are not marked.`);
      }
      if (!excluded && content === null) omissions.push(`The content of ${file.path} could not be read (binary, too large, or unavailable).`);
      return {
        path: file.path,
        previousPath: file.previousPath,
        status: file.status,
        language: languageForPath(file.path),
        isTest: isTestPath(file.path),
        additions: file.additions,
        deletions: file.deletions,
        content,
        diff,
        excluded,
        reason: excluded ? "matches an exclude pattern" : "changed in this pull request",
        windowed: false,
      } satisfies ContextFile;
    }),
  );

  const ctx: AnalysisContext = { pr, changed, related: [], repoMap: [], repoMapOmitted: 0, omissions };

  if (analysis.includeRelatedFiles) {
    const candidates = relatedCandidates(ctx, analysis.includeTests).slice(0, analysis.maxRelatedFiles);
    await addRelatedFiles(ctx, source, candidates, analysis.maxRelatedFiles, logger);
  }

  const map = repositoryMap(pr.tree, changed.map((f) => f.path), 2500);
  ctx.repoMap = map.paths;
  ctx.repoMapOmitted = map.omitted;
  if (pr.treeTruncated) omissions.push("The repository tree was truncated by the code host; the repository map is incomplete.");

  fitToBudget(ctx, analysis.maxContextTokens, logger);
  return ctx;
}

/** Adds unchanged repository files to the context (deduplicated, existing in the tree, readable). */
export async function addRelatedFiles(ctx: AnalysisContext, source: PullRequestSource, candidates: { path: string; reason: string }[], limit: number, logger: Logger): Promise<string[]> {
  const known = new Set([...ctx.changed.map((f) => f.path), ...ctx.related.map((f) => f.path)]);
  const tree = new Set(ctx.pr.tree);
  const added: string[] = [];
  for (const candidate of candidates) {
    if (added.length >= limit) break;
    if (known.has(candidate.path) || !tree.has(candidate.path)) continue;
    known.add(candidate.path);
    const content = await source.readFile(candidate.path, "head");
    if (content === null) {
      logger.debug(`skipped related file ${candidate.path}: unreadable`);
      continue;
    }
    ctx.related.push({
      path: candidate.path,
      previousPath: null,
      status: "context",
      language: languageForPath(candidate.path),
      isTest: isTestPath(candidate.path),
      additions: 0,
      deletions: 0,
      content,
      diff: null,
      excluded: false,
      reason: candidate.reason,
      windowed: false,
    });
    added.push(candidate.path);
  }
  return added;
}

function relatedCandidates(ctx: AnalysisContext, includeTests: boolean): { path: string; reason: string }[] {
  const tree = new Set(ctx.pr.tree);
  const treeList = ctx.pr.tree;
  const out: { path: string; reason: string }[] = [];
  for (const file of ctx.changed) {
    if (file.excluded || file.content === null || file.status === "removed") continue;
    for (const spec of extractImports(file.content)) {
      const resolved = resolveImport(spec, file.path, tree, treeList);
      if (resolved) out.push({ path: resolved, reason: `imported by ${file.path}` });
    }
    if (includeTests && !file.isTest) {
      for (const test of findTestCounterparts(file.path, treeList)) out.push({ path: test, reason: `tests ${file.path}` });
    }
  }
  return out;
}

/** Paths closest to the changed directories first, then the rest, capped at `limit`. */
export function repositoryMap(tree: string[], changedPaths: string[], limit: number): { paths: string[]; omitted: number } {
  if (tree.length <= limit) return { paths: [...tree].sort(), omitted: 0 };
  const dirs = changedPaths.map((p) => posix.dirname(p).split("/"));
  const score = (path: string) => {
    const parts = posix.dirname(path).split("/");
    let best = Infinity;
    for (const dir of dirs) {
      let common = 0;
      while (common < dir.length && common < parts.length && dir[common] === parts[common]) common++;
      best = Math.min(best, dir.length - common + (parts.length - common));
    }
    return best;
  };
  const ranked = [...tree].sort((a, b) => score(a) - score(b) || a.localeCompare(b)).slice(0, limit);
  return { paths: ranked.sort(), omitted: tree.length - limit };
}

export function splitLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

// --- Rendering for prompts --------------------------------------------------

const WINDOW_CONTEXT = 12;

/**
 * One annotated listing per file: head line numbers, `+` for added lines, `-` for removed lines
 * (unnumbered, shown where they were). The AI references lines by these numbers.
 */
export function renderAnnotatedFile(file: ContextFile, windowed: boolean): string {
  if (file.content === null) {
    if (!file.diff) return "(content unavailable)";
    return renderPatchOnly(file);
  }
  const lines = splitLines(file.content);
  const width = String(lines.length).length;
  if (file.status === "removed") {
    return lines.map((l, i) => `${String(i + 1).padStart(width)} - ${l}`).join("\n");
  }
  const added = new Set<number>();
  file.diff?.added.forEach((r) => {
    for (let n = r.start; n <= r.end; n++) added.add(n);
  });
  const removedAfter = new Map<number, string[]>();
  file.diff?.removed.forEach((b) => removedAfter.set(b.afterLine, [...(removedAfter.get(b.afterLine) ?? []), ...b.lines]));

  const visible = windowed ? windowSet(file, lines.length) : null;
  const out: string[] = [];
  const pad = " ".repeat(width);
  let skipping = false;
  const emitRemoved = (after: number) => removedAfter.get(after)?.forEach((l) => out.push(`${pad} - ${l}`));
  emitRemoved(0);
  lines.forEach((text, i) => {
    const n = i + 1;
    if (visible && !visible.has(n)) {
      if (!skipping) out.push(`${pad}   … (unchanged lines omitted) …`);
      skipping = true;
      return;
    }
    skipping = false;
    out.push(`${String(n).padStart(width)} ${added.has(n) ? "+" : " "} ${text}`);
    emitRemoved(n);
  });
  return out.join("\n");
}

function windowSet(file: ContextFile, total: number): Set<number> {
  const set = new Set<number>();
  const mark = (s: number, e: number) => {
    for (let n = Math.max(1, s - WINDOW_CONTEXT); n <= Math.min(total, e + WINDOW_CONTEXT); n++) set.add(n);
  };
  file.diff?.added.forEach((r) => mark(r.start, r.end));
  file.diff?.removed.forEach((b) => mark(b.afterLine, b.afterLine + 1));
  return set;
}

function renderPatchOnly(file: ContextFile): string {
  return `(full content unavailable; diff hunks only, head line numbers in hunk headers)\n${file.diff?.hunks
    .map((h) => `@@ base ${h.baseStart},${h.baseLength} head ${h.headStart},${h.headLength} @@`)
    .join("\n")}`;
}

function renderFile(file: ContextFile): string {
  const attrs = [
    `path="${file.path}"`,
    `status="${file.status}"`,
    file.previousPath ? `previous_path="${file.previousPath}"` : "",
    file.isTest ? `test="true"` : "",
    file.status === "removed" ? `numbering="base"` : `numbering="head"`,
    file.status !== "context" ? `additions="${file.additions}" deletions="${file.deletions}"` : `reason="${file.reason}"`,
    file.windowed ? `windowed="true"` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const tag = file.status === "context" ? "related_file" : "changed_file";
  return `<${tag} ${attrs}>\n${renderAnnotatedFile(file, file.windowed)}\n</${tag}>`;
}

export function renderContext(ctx: AnalysisContext): string {
  const { info } = ctx.pr;
  const parts: string[] = [];
  parts.push(
    [
      `<pull_request>`,
      `repository: ${info.owner}/${info.repo}`,
      `number: ${info.number}`,
      `title: ${info.title}`,
      `author: ${info.author.login}`,
      `branches: ${info.headRef} -> ${info.baseRef}`,
      `state: ${info.state}${info.isDraft ? " (draft)" : ""}`,
      `labels: ${info.labels.join(", ") || "(none)"}`,
      `stats: ${info.stats.changedFiles} files, +${info.stats.additions} -${info.stats.deletions}, ${info.stats.commits} commits`,
      `<description>\n${info.description.trim() || "(no description)"}\n</description>`,
      `<commits>\n${info.commits.map((c) => `- ${c.sha.slice(0, 7)} ${c.message.split("\n")[0]}`).join("\n")}\n</commits>`,
      `</pull_request>`,
    ].join("\n"),
  );

  const excluded = ctx.changed.filter((f) => f.excluded);
  if (excluded.length > 0) {
    parts.push(`<listed_not_analyzed>\n${excluded.map((f) => `${f.path} (${f.status}, +${f.additions} -${f.deletions})`).join("\n")}\n</listed_not_analyzed>`);
  }

  parts.push(
    `<repository_map count="${ctx.repoMap.length}"${ctx.repoMapOmitted ? ` omitted="${ctx.repoMapOmitted}"` : ""}>\n${ctx.repoMap.join("\n")}\n</repository_map>`,
  );

  for (const file of ctx.changed.filter((f) => !f.excluded)) parts.push(renderFile(file));
  for (const file of ctx.related) parts.push(renderFile(file));

  if (ctx.omissions.length > 0) parts.push(`<context_limits>\n${ctx.omissions.map((o) => `- ${o}`).join("\n")}\n</context_limits>`);
  return parts.join("\n\n");
}

/** Shrinks the context until it fits: drop related files from the end, then window large changed files. */
export function fitToBudget(ctx: AnalysisContext, maxTokens: number, logger: Logger): void {
  let tokens = estimateTokens(renderContext(ctx));
  while (tokens > maxTokens && ctx.related.length > 0) {
    const dropped = ctx.related.pop()!;
    ctx.omissions.push(`Related file ${dropped.path} was left out to fit the context budget.`);
    tokens = estimateTokens(renderContext(ctx));
  }
  const bySize = ctx.changed
    .filter((f) => !f.excluded && f.content !== null && f.status !== "removed")
    .sort((a, b) => (b.content?.length ?? 0) - (a.content?.length ?? 0));
  for (const file of bySize) {
    if (tokens <= maxTokens) break;
    file.windowed = true;
    ctx.omissions.push(`Only the regions around the changes in ${file.path} were shown to the AI (file too large for the context budget).`);
    tokens = estimateTokens(renderContext(ctx));
  }
  if (tokens > maxTokens) {
    ctx.omissions.push(`The context still exceeds the budget (${tokens} estimated tokens); some files may be truncated by the provider.`);
    logger.warn(`Context is ~${tokens} tokens, above the configured budget of ${maxTokens}.`);
  }
  logger.debug(`context: ~${tokens} tokens, ${ctx.changed.length} changed files, ${ctx.related.length} related files`);
}
