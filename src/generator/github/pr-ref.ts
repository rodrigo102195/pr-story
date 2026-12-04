import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { PullRequestRef } from "./types.js";

const run = promisify(execFile);

export class PullRequestRefError extends Error {
  override name = "PullRequestRefError";
}

/** Parses `https://host/owner/repo/pull/123[/...]`, `owner/repo#123`, or a bare number (with a repository). */
export function parsePullRequestRef(input: string, repository?: { host: string; owner: string; repo: string } | null): PullRequestRef {
  const value = input.trim();

  const url = /^https?:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull\/(\d+)(?:[/?#].*)?$/i.exec(value);
  if (url) return { host: url[1]!.toLowerCase(), owner: url[2]!, repo: url[3]!, number: Number(url[4]) };

  const short = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(value);
  if (short) return { host: repository?.host ?? "github.com", owner: short[1]!, repo: short[2]!, number: Number(short[3]) };

  const bare = /^#?(\d+)$/.exec(value);
  if (bare) {
    if (!repository) {
      throw new PullRequestRefError(
        `"${input}" is a pull request number, but no GitHub repository was found here. Run inside a clone with a GitHub remote, or pass a full pull request URL.`,
      );
    }
    return { ...repository, number: Number(bare[1]) };
  }

  throw new PullRequestRefError(`Cannot read "${input}" as a pull request. Use a URL (https://github.com/owner/repo/pull/123), owner/repo#123, or a number.`);
}

/** Parses git remote URLs: https://host/owner/repo(.git), git@host:owner/repo(.git), ssh://git@host/owner/repo(.git). */
export function parseRemoteUrl(remote: string): { host: string; owner: string; repo: string } | null {
  const value = remote.trim();
  const patterns = [
    /^https?:\/\/(?:[^@/]+@)?([^/]+)\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i,
    /^ssh:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i,
    /^(?:[^@/]+@)?([^:/]+):([^/]+)\/([^/]+?)(?:\.git)?\/?$/i,
  ];
  for (const pattern of patterns) {
    const m = pattern.exec(value);
    if (m) return { host: m[1]!.toLowerCase(), owner: m[2]!, repo: m[3]! };
  }
  return null;
}

/** Detects the repository of the git clone at `cwd` from its `origin` remote (or the first remote). */
export async function detectRepository(cwd: string): Promise<{ host: string; owner: string; repo: string } | null> {
  try {
    const { stdout } = await run("git", ["remote", "-v"], { cwd });
    const lines = stdout.split("\n").filter(Boolean);
    const origin = lines.find((l) => l.startsWith("origin\t")) ?? lines[0];
    if (!origin) return null;
    const url = origin.split(/\s+/)[1];
    return url ? parseRemoteUrl(url) : null;
  } catch {
    return null;
  }
}

export function apiUrlForHost(host: string, configured: string): string {
  if (host === "github.com") return configured;
  // GitHub Enterprise Server convention, unless the configuration already points somewhere specific.
  return configured === "https://api.github.com" ? `https://${host}/api/v3` : configured;
}
