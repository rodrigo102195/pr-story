import { describe, expect, it } from "vitest";
import { GitHubClient, GitHubError, nextLink, resolveGitHubToken, type FetchLike } from "../../src/generator/github/client.js";
import { GitHubPullRequestSource } from "../../src/generator/github/source.js";

type Handler = (url: string, init: RequestInit | undefined) => Response | Promise<Response>;

function mockFetch(routes: Record<string, Handler | Handler[]>) {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  const fetch: FetchLike = async (url, init) => {
    requests.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    const key = Object.keys(routes).find((k) => url.startsWith(k) || url.includes(k));
    if (!key) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    const route = routes[key]!;
    const handler = Array.isArray(route) ? (route.length > 1 ? route.shift()! : route[0]!) : route;
    return handler(url, init);
  };
  return { fetch, requests };
}

const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...(init.headers ?? {}) }, ...init });
const noSleep = async () => {};

describe("GitHubClient", () => {
  it("authenticates, sets API headers and follows pagination", async () => {
    const { fetch, requests } = mockFetch({
      "/items?per_page=100": () => json([1, 2], { headers: { link: '<https://api.github.com/items?page=2>; rel="next", <https://api.github.com/items?page=2>; rel="last"' } }),
      "/items?page=2": () => json([3]),
    });
    const client = new GitHubClient({ apiUrl: "https://api.github.com", token: "ghp_secret", fetch, sleep: noSleep });
    expect(await client.paginate<number>("/items")).toEqual([1, 2, 3]);
    expect(requests[0]!.headers).toMatchObject({ Authorization: "Bearer ghp_secret", Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" });
  });

  it("retries server errors and rate limits, then succeeds", async () => {
    const { fetch, requests } = mockFetch({
      "/flaky": [() => new Response("", { status: 502 }), () => new Response("", { status: 429, headers: { "retry-after": "1" } }), () => json({ ok: true })],
    });
    const delays: number[] = [];
    const client = new GitHubClient({ apiUrl: "https://api.github.com", token: null, fetch, sleep: async (ms) => void delays.push(ms) });
    expect(await client.json("/flaky")).toEqual({ ok: true });
    expect(requests).toHaveLength(3);
    expect(delays[1]).toBe(1000);
  });

  it("explains 404s, auth failures and exhausted rate limits", async () => {
    const { fetch } = mockFetch({
      "/missing": () => json({ message: "Not Found" }, { status: 404 }),
      "/auth": () => json({ message: "Bad credentials" }, { status: 401 }),
      "/limited": () => json({ message: "API rate limit exceeded" }, { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1" } }),
    });
    const client = new GitHubClient({ apiUrl: "https://api.github.com", token: null, fetch, sleep: noSleep, maxRetries: 0 });
    await expect(client.json("/missing")).rejects.toThrow(/private: set GITHUB_TOKEN/);
    await expect(client.json("/auth")).rejects.toMatchObject({ status: 401 });
    await expect(client.json("/limited")).rejects.toThrow(/rate limit/);
    expect(await client.raw("/missing")).toBeNull();
    await expect(client.json("/auth")).rejects.toBeInstanceOf(GitHubError);
  });

  it("parses Link headers", () => {
    expect(nextLink('<https://x/a?page=3>; rel="next"')).toBe("https://x/a?page=3");
    expect(nextLink('<https://x/a?page=1>; rel="prev"')).toBeNull();
    expect(nextLink(null)).toBeNull();
  });
});

describe("GitHubPullRequestSource", () => {
  const repo = "https://api.github.com/repos/o/r";
  const pr = {
    number: 7, title: "Add thing", body: "Why", html_url: "https://github.com/o/r/pull/7", state: "closed", merged_at: "2026-01-02T00:00:00Z", draft: false,
    user: { login: "dev", html_url: "https://github.com/dev" }, created_at: "2026-01-01T00:00:00Z", updated_at: null, labels: [{ name: "feature" }],
    commits: 1, additions: 3, deletions: 1, changed_files: 2, base: { ref: "main", sha: "base111" }, head: { ref: "feat", sha: "head222" },
  };

  function source() {
    const { fetch, requests } = mockFetch({
      [`${repo}/pulls/7/commits`]: () => json([{ sha: "head222", html_url: "https://github.com/o/r/commit/head222", commit: { message: "Add thing\n\nbody", author: { name: "Dev" } }, author: { login: "dev" } }]),
      [`${repo}/pulls/7/files`]: () =>
        json([
          { filename: "src/new.ts", status: "added", additions: 2, deletions: 0, patch: "@@ -0,0 +1,2 @@\n+a\n+b" },
          { filename: "img/logo.png", status: "modified", additions: 0, deletions: 0 },
        ]),
      [`${repo}/pulls/7`]: () => json(pr),
      [`${repo}/git/trees/head222`]: () => json({ tree: [{ path: "src", type: "tree" }, { path: "src/new.ts", type: "blob" }, { path: "img/logo.png", type: "blob" }], truncated: false }),
      [`${repo}/contents/src/new.ts?ref=head222`]: () => new Response("a\nb\n"),
      [`${repo}/contents/img/logo.png?ref=head222`]: () => new Response("\u0000PNG"),
    });
    const client = new GitHubClient({ apiUrl: "https://api.github.com", token: null, fetch, sleep: noSleep });
    return { src: new GitHubPullRequestSource(client, { host: "github.com", owner: "o", repo: "r", number: 7 }, 100_000), requests };
  }

  it("loads metadata, commits, files and the tree", async () => {
    const { src } = source();
    const data = await src.load();
    expect(data.info).toMatchObject({ number: 7, state: "merged", author: { login: "dev" }, baseSha: "base111", headSha: "head222", labels: ["feature"] });
    expect(data.info.commits[0]).toMatchObject({ sha: "head222", author: "dev" });
    expect(data.files.map((f) => [f.path, f.status, f.patch !== null])).toEqual([
      ["src/new.ts", "added", true],
      ["img/logo.png", "modified", false],
    ]);
    expect(data.tree).toEqual(["src/new.ts", "img/logo.png"]);
  });

  it("reads text files at the right commit, skips binaries, and caches", async () => {
    const { src, requests } = source();
    await src.load();
    expect(await src.readFile("src/new.ts", "head")).toBe("a\nb\n");
    expect(await src.readFile("src/new.ts", "head")).toBe("a\nb\n");
    expect(await src.readFile("img/logo.png", "head")).toBeNull();
    expect(requests.filter((r) => r.url.includes("contents/src/new.ts"))).toHaveLength(1);
    expect(requests.find((r) => r.url.includes("contents/"))!.headers.Accept).toBe("application/vnd.github.raw+json");
  });
});

describe("resolveGitHubToken", () => {
  it("prefers configured environment variables in order", async () => {
    expect(await resolveGitHubToken({ tokenEnv: ["A", "B"], useGhCli: false, host: "github.com", env: { B: "second", A: "first" } })).toEqual({ token: "first", source: "$A" });
    expect(await resolveGitHubToken({ tokenEnv: ["A"], useGhCli: false, host: "github.com", env: {} })).toEqual({ token: null, source: "none" });
  });
});
