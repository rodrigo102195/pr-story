import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, deepMerge, defaultConfig, findConfigFile, loadConfig } from "../../src/config/config.js";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "pr-story-config-"));
}

describe("configuration", () => {
  it("has sensible defaults with no file", () => {
    const config = defaultConfig();
    expect(config.ai.provider).toBe("anthropic");
    expect(config.ai.apiKeyEnv).toBe("ANTHROPIC_API_KEY");
    expect(config.analysis.verify).toBe(true);
    expect(config.output.directory).toBe("./pr-story-output");
    expect(config.analysis.exclude).toContain("**/package-lock.json");
  });

  it("merges file values over defaults and flags over the file", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "pr-story.config.json"), JSON.stringify({ ai: { model: "file-model", effort: "medium" }, output: { directory: "out" } }));
    const nested = join(dir, "packages", "app");
    const { config, path } = loadConfig({ cwd: dir, overrides: { ai: { model: "flag-model" } } });
    expect(path).toBe(join(dir, "pr-story.config.json"));
    expect(config.ai.model).toBe("flag-model");
    expect(config.ai.effort).toBe("medium");
    expect(config.output.directory).toBe("out");
    expect(config.ai.maxRetries).toBe(3);
    expect(findConfigFile(nested)).toBe(join(dir, "pr-story.config.json"));
  });

  it("reports invalid values and unknown keys with their path", () => {
    const dir = tempDir();
    writeFileSync(join(dir, ".pr-story.json"), JSON.stringify({ ai: { effort: "extreme" }, extra: true }));
    expect(() => loadConfig({ cwd: dir })).toThrow(ConfigError);
    try {
      loadConfig({ cwd: dir });
    } catch (error) {
      expect((error as Error).message).toMatch(/ai\.effort/);
      expect((error as Error).message).toMatch(/extra/);
    }
  });

  it("reports malformed JSON", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "pr-story.config.json"), "{ nope");
    expect(() => loadConfig({ cwd: dir })).toThrow(/not valid JSON/);
  });

  it("deep-merges without letting undefined erase values", () => {
    expect(deepMerge({ a: { b: 1, c: 2 } }, { a: { b: undefined, c: 3 } })).toEqual({ a: { b: 1, c: 3 } });
  });
});

describe("example configuration", () => {
  it("the documented example config is valid", () => {
    const root = join(import.meta.dirname, "..", "..");
    expect(() => loadConfig({ cwd: root, path: "pr-story.config.example.json" })).not.toThrow();
  });
});
