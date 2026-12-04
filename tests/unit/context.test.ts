import { describe, expect, it } from "vitest";
import { fitToBudget, renderAnnotatedFile, repositoryMap, splitLines, type AnalysisContext, type ContextFile } from "../../src/generator/context/builder.js";
import { globToRegExp, matchesAny } from "../../src/generator/context/glob.js";
import { isTestPath, languageForPath } from "../../src/generator/context/languages.js";
import { extractImports, findTestCounterparts, resolveImport } from "../../src/generator/context/related.js";
import { silentLogger } from "../../src/generator/logger.js";

describe("languages", () => {
  it.each([
    ["src/a.ts", "typescript"],
    ["lib/x.py", "python"],
    ["Dockerfile", "dockerfile"],
    ["build/Makefile", "makefile"],
    ["config.yml", "yaml"],
    ["notes.unknownext", "plaintext"],
  ])("%s → %s", (path, language) => expect(languageForPath(path)).toBe(language));

  it.each(["test/a.ts", "src/a.test.ts", "tests/test_plan.py", "pkg/x_test.go", "src/FooTest.java", "spec/a_spec.rb"])("%s is a test", (p) => expect(isTestPath(p)).toBe(true));
  it("does not flag ordinary files", () => expect(isTestPath("src/testing-utils-free.ts")).toBe(false));
});

describe("glob", () => {
  it("matches any depth with **", () => {
    expect(matchesAny("package-lock.json", ["**/package-lock.json"])).toBe(true);
    expect(matchesAny("web/package-lock.json", ["**/package-lock.json"])).toBe(true);
    expect(matchesAny("a/dist/b/c.js", ["**/dist/**"])).toBe(true);
    expect(matchesAny("src/distance.ts", ["**/dist/**"])).toBe(false);
    expect(globToRegExp("*.lock").test("a/b.lock")).toBe(false);
  });
});

describe("related files", () => {
  const tree = ["src/a.ts", "src/util/index.ts", "src/b.ts", "pkg/mod/core.py", "pkg/mod/__init__.py", "pkg/helpers.py", "test/a.test.ts", "tests/test_core.py"];
  const set = new Set(tree);

  it("extracts imports across languages", () => {
    const ts = `import { x } from "./util";\nimport type { Y } from "../b.js";\nconst z = require("./c");`;
    expect(extractImports(ts)).toEqual(expect.arrayContaining(["./util", "../b.js", "./c"]));
    expect(extractImports("from pkg.mod.core import thing\nfrom . import helpers\nimport os")).toEqual(expect.arrayContaining(["pkg.mod.core", ".", "os"]));
  });

  it("resolves relative, ESM .js and index imports", () => {
    expect(resolveImport("./util", "src/a.ts", set)).toBe("src/util/index.ts");
    expect(resolveImport("./b.js", "src/a.ts", set)).toBe("src/b.ts");
    expect(resolveImport("lodash", "src/a.ts", set)).toBeNull();
  });

  it("resolves Python dotted and relative imports", () => {
    expect(resolveImport("pkg.mod.core", "app/main.py", set)).toBe("pkg/mod/core.py");
    expect(resolveImport("..helpers", "pkg/mod/core.py", set)).toBe("pkg/helpers.py");
  });

  it("finds mirrored test files", () => {
    expect(findTestCounterparts("src/a.ts", tree)).toEqual(["test/a.test.ts"]);
    expect(findTestCounterparts("pkg/mod/core.py", tree)).toEqual(["tests/test_core.py"]);
  });
});

function file(partial: Partial<ContextFile>): ContextFile {
  return {
    path: "src/x.ts", previousPath: null, status: "modified", language: "typescript", isTest: false,
    additions: 0, deletions: 0, content: null, diff: null, excluded: false, reason: "", windowed: false, ...partial,
  };
}

describe("annotated listings", () => {
  it("numbers head lines, marks additions and places removed lines", () => {
    const f = file({ content: "a\nB\nc\n", diff: { added: [{ start: 2, end: 2 }], removed: [{ afterLine: 1, baseStart: 2, lines: ["b"] }], hunks: [] } });
    expect(renderAnnotatedFile(f, false).split("\n")).toEqual(["1   a", "  - b", "2 + B", "3   c"]);
  });

  it("numbers removed files on the base side", () => {
    expect(renderAnnotatedFile(file({ status: "removed", content: "x\ny" }), false)).toBe("1 - x\n2 - y");
  });

  it("windows long files around the changes", () => {
    const content = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join("\n");
    const f = file({ content, diff: { added: [{ start: 50, end: 50 }], removed: [], hunks: [] } });
    const out = renderAnnotatedFile(f, true);
    expect(out).toContain("50 + line 50");
    expect(out).not.toContain(" line 10\n");
    expect(out).toContain("unchanged lines omitted");
  });

  it("splits lines without inventing a trailing empty line", () => {
    expect(splitLines("a\r\nb\n")).toEqual(["a", "b"]);
    expect(splitLines("")).toEqual([""]);
  });
});

describe("budget", () => {
  it("drops related files first, then windows large changed files, and records why", () => {
    const big = Array.from({ length: 3000 }, (_, i) => `const value${i} = ${i};`).join("\n");
    const ctx = {
      pr: { info: { owner: "o", repo: "r", number: 1, title: "t", author: { login: "a" }, headRef: "h", baseRef: "b", state: "open", isDraft: false, labels: [], stats: { changedFiles: 1, additions: 1, deletions: 0, commits: 1 }, description: "", commits: [] }, tree: [], files: [] },
      changed: [file({ path: "src/big.ts", content: big, diff: { added: [{ start: 1500, end: 1500 }], removed: [], hunks: [] } })],
      related: [file({ path: "src/rel.ts", status: "context", content: big, reason: "imported" })],
      repoMap: [],
      repoMapOmitted: 0,
      omissions: [],
    } as unknown as AnalysisContext;
    fitToBudget(ctx, 10_000, silentLogger);
    expect(ctx.related).toHaveLength(0);
    expect(ctx.changed[0]!.windowed).toBe(true);
    expect(ctx.omissions.join(" ")).toMatch(/src\/rel\.ts.*budget/);
  });

  it("keeps the repository map close to the change when it is large", () => {
    const tree = [...Array.from({ length: 50 }, (_, i) => `far/away/f${i}.ts`), "src/feature/a.ts", "src/feature/b.ts"];
    const map = repositoryMap(tree, ["src/feature/a.ts"], 10);
    expect(map.paths).toContain("src/feature/b.ts");
    expect(map.omitted).toBe(42);
  });
});
