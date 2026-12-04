import { readFileSync } from "node:fs";
import type { PullRequestInfo } from "../../schemas/story.js";
import type { GitHubClient } from "./client.js";
import type { ChangeStatus, ChangedFile, PullRequestData, PullRequestRef, PullRequestSource } from "./types.js";

// --- GitHub REST shapes (only the fields we use) ----------------------------

interface GhUser {
  login: string;
  html_url?: string;
}

export interface GhPullRequest {
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: "open" | "closed";
  merged_at: string | null;
  draft?: boolean;
  user: GhUser | null;
  created_at: string;
  updated_at: string | null;
  labels: { name: string }[];
  commits: number;
  additions: number;
  deletions: number;
  changed_files: number;
  base: { ref: string; sha: string };
  head: { ref: string; sha: string };
}

export interface GhCommit {
  sha: string;
  html_url?: string;
  commit: { message: string; author: { name?: string } | null };
  author: GhUser | null;
}

export interface GhFile {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
}

export interface GhTree {
  tree: { path: string; type: string }[];
  truncated: boolean;
}

// --- Normalization ----------------------------------------------------------

export function normalizeStatus(status: string): ChangeStatus {
  switch (status) {
    case "added":
    case "copied":
      return "added";
    case "removed":
      return "removed";
    case "renamed":
      return "renamed";
    default:
      return "modified";
  }
}

export function toChangedFile(file: GhFile): ChangedFile {
  return {
    path: file.filename,
    previousPath: file.previous_filename ?? null,
    status: normalizeStatus(file.status),
    additions: file.additions,
    deletions: file.deletions,
    patch: file.patch ?? null,
  };
}

export function toPullRequestInfo(ref: PullRequestRef, pr: GhPullRequest, commits: GhCommit[]): PullRequestInfo {
  return {
    host: ref.host,
    owner: ref.owner,
    repo: ref.repo,
    number: pr.number,
    title: pr.title,
    url: pr.html_url,
    author: { login: pr.user?.login ?? "unknown", url: pr.user?.html_url ?? null },
    state: pr.merged_at ? "merged" : pr.state,
    isDraft: Boolean(pr.draft),
    baseRef: pr.base.ref,
    headRef: pr.head.ref,
    baseSha: pr.base.sha,
    headSha: pr.head.sha,
    createdAt: pr.created_at,
    updatedAt: pr.updated_at,
    description: pr.body ?? "",
    labels: pr.labels.map((l) => l.name),
    stats: { commits: pr.commits, additions: pr.additions, deletions: pr.deletions, changedFiles: pr.changed_files },
    commits: commits.map((c) => ({
      sha: c.sha,
      message: c.commit.message,
      author: c.author?.login ?? c.commit.author?.name ?? "unknown",
      url: c.html_url ?? null,
    })),
  };
}

function looksBinary(text: string): boolean {
  return text.slice(0, 8000).includes("\u0000");
}

// --- Live source ------------------------------------------------------------

export class GitHubPullRequestSource implements PullRequestSource {
  private shas: { head: string; base: string } | null = null;
  private readonly cache = new Map<string, Promise<string | null>>();

  constructor(
    private readonly client: GitHubClient,
    private readonly ref: PullRequestRef,
    private readonly maxFileBytes: number,
  ) {}

  async load(): Promise<PullRequestData> {
    const repoPath = `/repos/${enc(this.ref.owner)}/${enc(this.ref.repo)}`;
    const pr = await this.client.json<GhPullRequest>(`${repoPath}/pulls/${this.ref.number}`);
    const [commits, files, tree] = await Promise.all([
      this.client.paginate<GhCommit>(`${repoPath}/pulls/${this.ref.number}/commits`, 250),
      this.client.paginate<GhFile>(`${repoPath}/pulls/${this.ref.number}/files`, 3000),
      this.client.json<GhTree>(`${repoPath}/git/trees/${pr.head.sha}?recursive=1`).catch(() => ({ tree: [], truncated: true })),
    ]);
    this.shas = { head: pr.head.sha, base: pr.base.sha };
    return {
      ref: this.ref,
      info: toPullRequestInfo(this.ref, pr, commits),
      files: files.map(toChangedFile),
      tree: tree.tree.filter((t) => t.type === "blob").map((t) => t.path),
      treeTruncated: tree.truncated,
    };
  }

  readFile(path: string, side: "head" | "base"): Promise<string | null> {
    if (!this.shas) throw new Error("load() must be called before readFile()");
    const sha = this.shas[side];
    const key = `${sha}:${path}`;
    let pending = this.cache.get(key);
    if (!pending) {
      const url = `/repos/${enc(this.ref.owner)}/${enc(this.ref.repo)}/contents/${path.split("/").map(enc).join("/")}?ref=${sha}`;
      pending = this.client.raw(url).then((text) => {
        if (text === null || looksBinary(text)) return null;
        if (Buffer.byteLength(text) > this.maxFileBytes) return null;
        return text;
      });
      this.cache.set(key, pending);
    }
    return pending;
  }
}

function enc(value: string): string {
  return encodeURIComponent(value);
}

// --- Fixture source ---------------------------------------------------------

/** Recorded pull request data: used by tests, examples and offline demos. */
export interface PullRequestFixture {
  ref: PullRequestRef;
  pullRequest: GhPullRequest;
  commits: GhCommit[];
  files: GhFile[];
  tree: string[];
  contents: { head: Record<string, string>; base: Record<string, string> };
}

export class FixturePullRequestSource implements PullRequestSource {
  constructor(private readonly fixture: PullRequestFixture) {}

  static fromFile(path: string): FixturePullRequestSource {
    return new FixturePullRequestSource(JSON.parse(readFileSync(path, "utf8")) as PullRequestFixture);
  }

  async load(): Promise<PullRequestData> {
    const f = this.fixture;
    return {
      ref: f.ref,
      info: toPullRequestInfo(f.ref, f.pullRequest, f.commits),
      files: f.files.map(toChangedFile),
      tree: f.tree,
      treeTruncated: false,
    };
  }

  async readFile(path: string, side: "head" | "base"): Promise<string | null> {
    return this.fixture.contents[side][path] ?? null;
  }
}
