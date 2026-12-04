/**
 * Minimal GitHub REST client built on fetch: authentication, pagination, and retries for
 * rate limits and transient server errors. No SDK dependency.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class GitHubError extends Error {
  override name = "GitHubError";
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface GitHubClientOptions {
  apiUrl: string;
  token: string | null;
  fetch?: FetchLike;
  maxRetries?: number;
  /** Injected for tests so retries do not wait. */
  sleep?: (ms: number) => Promise<void>;
  userAgent?: string;
}

export class GitHubClient {
  private readonly fetchImpl: FetchLike;
  private readonly sleep: (ms: number) => Promise<void>;
  requestCount = 0;

  constructor(private readonly options: GitHubClientOptions) {
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  get authenticated(): boolean {
    return Boolean(this.options.token);
  }

  async json<T>(path: string): Promise<T> {
    const response = await this.request(path, "application/vnd.github+json");
    return (await response.json()) as T;
  }

  /** Returns raw file contents, or null for 404s. */
  async raw(path: string): Promise<string | null> {
    try {
      const response = await this.request(path, "application/vnd.github.raw+json");
      return await response.text();
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return null;
      throw error;
    }
  }

  /** Follows `Link: rel="next"` headers and concatenates array pages. */
  async paginate<T>(path: string, limit = 3000): Promise<T[]> {
    const items: T[] = [];
    let next: string | null = withQuery(path, "per_page=100");
    while (next && items.length < limit) {
      const response = await this.request(next, "application/vnd.github+json");
      items.push(...((await response.json()) as T[]));
      next = nextLink(response.headers.get("link"));
    }
    return items;
  }

  private async request(pathOrUrl: string, accept: string): Promise<Response> {
    const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${this.options.apiUrl.replace(/\/$/, "")}${pathOrUrl}`;
    const headers: Record<string, string> = {
      Accept: accept,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": this.options.userAgent ?? "pr-story",
    };
    if (this.options.token) headers.Authorization = `Bearer ${this.options.token}`;

    const maxRetries = this.options.maxRetries ?? 3;
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        this.requestCount++;
        response = await this.fetchImpl(url, { headers });
      } catch (error) {
        if (attempt < maxRetries) {
          await this.sleep(backoff(attempt));
          continue;
        }
        throw new GitHubError(`Network error calling GitHub: ${(error as Error).message}`, 0);
      }
      if (response.ok) return response;

      const retryable = response.status >= 500 || response.status === 429 || isSecondaryRateLimit(response);
      if (retryable && attempt < maxRetries) {
        await this.sleep(retryDelay(response, attempt));
        continue;
      }
      throw new GitHubError(await describeFailure(response, url, this.authenticated), response.status);
    }
  }
}

function withQuery(path: string, query: string): string {
  return path.includes("?") ? `${path}&${query}` : `${path}?${query}`;
}

export function nextLink(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    const m = /<([^>]+)>;\s*rel="next"/.exec(part);
    if (m) return m[1]!;
  }
  return null;
}

function isSecondaryRateLimit(response: Response): boolean {
  return response.status === 403 && (response.headers.get("retry-after") !== null || response.headers.get("x-ratelimit-remaining") === "0");
}

function backoff(attempt: number): number {
  return Math.min(30_000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 250);
}

function retryDelay(response: Response, attempt: number): number {
  const retryAfter = Number(response.headers.get("retry-after"));
  if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(60_000, retryAfter * 1000);
  const reset = Number(response.headers.get("x-ratelimit-reset"));
  if (response.headers.get("x-ratelimit-remaining") === "0" && Number.isFinite(reset) && reset > 0) {
    const wait = reset * 1000 - Date.now();
    if (wait > 0 && wait <= 60_000) return wait;
  }
  return backoff(attempt);
}

async function describeFailure(response: Response, url: string, authenticated: boolean): Promise<string> {
  let detail = "";
  try {
    const body = (await response.json()) as { message?: string };
    detail = body.message ?? "";
  } catch {
    // ignore unreadable bodies
  }
  const where = url.replace(/\?.*$/, "");
  if (response.status === 401) return `GitHub rejected the token (401). Check GITHUB_TOKEN / GH_TOKEN or run \`gh auth login\`.`;
  if (response.status === 404) {
    return `Not found on GitHub (404): ${where}.${authenticated ? "" : " The repository may be private: set GITHUB_TOKEN or run `gh auth login`."}`;
  }
  if (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0") {
    return `GitHub API rate limit exhausted.${authenticated ? "" : " Unauthenticated requests are limited to 60 per hour: set GITHUB_TOKEN or run `gh auth login`."}`;
  }
  return `GitHub request failed (${response.status}) for ${where}${detail ? `: ${detail}` : ""}`;
}

/** Resolves a token from the configured environment variables, then optionally from the gh CLI. */
export async function resolveGitHubToken(options: { tokenEnv: string[]; useGhCli: boolean; host: string; env?: NodeJS.ProcessEnv }): Promise<{ token: string | null; source: string }> {
  const env = options.env ?? process.env;
  for (const name of options.tokenEnv) {
    const value = env[name]?.trim();
    if (value) return { token: value, source: `$${name}` };
  }
  if (options.useGhCli) {
    try {
      const { stdout } = await run("gh", ["auth", "token", "--hostname", options.host], { timeout: 10_000 });
      const token = stdout.trim();
      if (token) return { token, source: "gh auth token" };
    } catch {
      // gh not installed or not logged in
    }
  }
  return { token: null, source: "none" };
}
