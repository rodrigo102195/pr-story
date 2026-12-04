import type { PullRequestInfo } from "../../schemas/story.js";

export interface PullRequestRef {
  host: string;
  owner: string;
  repo: string;
  number: number;
}

export type ChangeStatus = "added" | "modified" | "removed" | "renamed";

export interface ChangedFile {
  path: string;
  previousPath: string | null;
  status: ChangeStatus;
  additions: number;
  deletions: number;
  /** Unified diff hunks as returned by the code host. Null when the host omits it (binary or very large). */
  patch: string | null;
}

export interface PullRequestData {
  ref: PullRequestRef;
  info: PullRequestInfo;
  files: ChangedFile[];
  /** Every file path in the head tree (may be truncated for very large repositories). */
  tree: string[];
  treeTruncated: boolean;
}

/**
 * Where pull request data comes from. The live implementation talks to the GitHub REST API;
 * the fixture implementation replays recorded data (tests, examples, offline demos).
 */
export interface PullRequestSource {
  load(): Promise<PullRequestData>;
  /** Reads a file at the head or base commit. Returns null when it does not exist or is binary. */
  readFile(path: string, side: "head" | "base"): Promise<string | null>;
}
