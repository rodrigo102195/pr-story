import { describe, expect, it } from "vitest";
import { apiUrlForHost, parsePullRequestRef, parseRemoteUrl, PullRequestRefError } from "../../src/generator/github/pr-ref.js";

describe("parsePullRequestRef", () => {
  it("reads pull request URLs, including sub-pages", () => {
    expect(parsePullRequestRef("https://github.com/prstory-sample-labs/widgets/pull/123")).toEqual({ host: "github.com", owner: "prstory-sample-labs", repo: "widgets", number: 123 });
    expect(parsePullRequestRef("https://github.com/o/r/pull/9/files#diff-1")).toMatchObject({ number: 9 });
    expect(parsePullRequestRef("https://git.example.dev/team/app/pull/4")).toMatchObject({ host: "git.example.dev" });
  });

  it("reads owner/repo#number", () => {
    expect(parsePullRequestRef("o/r.js#77")).toEqual({ host: "github.com", owner: "o", repo: "r.js", number: 77 });
  });

  it("reads a bare number when the repository is known", () => {
    expect(parsePullRequestRef("#42", { host: "github.com", owner: "o", repo: "r" })).toEqual({ host: "github.com", owner: "o", repo: "r", number: 42 });
  });

  it("explains what to do with a bare number outside a repository", () => {
    expect(() => parsePullRequestRef("42", null)).toThrow(PullRequestRefError);
    expect(() => parsePullRequestRef("42", null)).toThrow(/full pull request URL/);
  });

  it("rejects unrelated input", () => {
    expect(() => parsePullRequestRef("not a pr")).toThrow(/Cannot read/);
  });
});

describe("parseRemoteUrl", () => {
  it.each([
    ["https://github.com/o/r.git", { host: "github.com", owner: "o", repo: "r" }],
    ["https://github.com/o/r", { host: "github.com", owner: "o", repo: "r" }],
    ["git@github.com:o/r.git", { host: "github.com", owner: "o", repo: "r" }],
    ["ssh://git@github.com/o/r.git", { host: "github.com", owner: "o", repo: "r" }],
    ["https://user@git.example.dev/team/app.git", { host: "git.example.dev", owner: "team", repo: "app" }],
  ])("%s", (url, expected) => {
    expect(parseRemoteUrl(url)).toEqual(expected);
  });

  it("returns null for non-repository remotes", () => {
    expect(parseRemoteUrl("/local/path")).toBeNull();
  });
});

describe("apiUrlForHost", () => {
  it("uses the configured API for github.com and the /api/v3 convention elsewhere", () => {
    expect(apiUrlForHost("github.com", "https://api.github.com")).toBe("https://api.github.com");
    expect(apiUrlForHost("git.example.dev", "https://api.github.com")).toBe("https://git.example.dev/api/v3");
    expect(apiUrlForHost("git.example.dev", "https://custom/api")).toBe("https://custom/api");
  });
});
