import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateStoryDocument } from "../../src/schemas/validate.js";
import { EXAMPLES, ROOT } from "../helpers.js";

function cli(args: string[], cwd = ROOT) {
  const result = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), join(ROOT, "scripts/dev-cli.ts"), ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GITHUB_TOKEN: "", GH_TOKEN: "", NO_COLOR: "1" },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

const temp = () => mkdtempSync(join(tmpdir(), "pr-story-cli-"));

describe("pr-story CLI", () => {
  it("generates a story end to end from recorded data", () => {
    const out = temp();
    const example = join(EXAMPLES, "webhook-retries");
    const result = cli(["generate", "prstory-sample-org/hookshot#142", "--github-fixture", join(example, "github.json"), "--ai-fixture", join(example, "ai"), "--out", out]);
    expect(result.stderr).toContain("Composing the review story");
    expect(result.code).toBe(0);
    expect(result.stdout.trim()).toMatch(/pr-story-142\.html$/);
    expect(existsSync(join(out, "pr-story-142.html"))).toBe(true);
    const story = JSON.parse(readFileSync(join(out, "pr-story-142.json"), "utf8"));
    expect(validateStoryDocument(story).ok).toBe(true);

    const valid = cli(["validate", join(out, "pr-story-142.json")]);
    expect(valid.code).toBe(0);
    expect(valid.stdout).toMatch(/✓ .* is a valid PR Story document/);

    const rendered = cli(["render", join(out, "pr-story-142.json"), "-o", join(out, "again.html")]);
    expect(rendered.code).toBe(0);
    expect(readFileSync(join(out, "again.html"), "utf8")).toContain('id="pr-story-data"');
  });

  it("reports invalid story files with paths and a non-zero exit code", () => {
    const dir = temp();
    writeFileSync(join(dir, "bad.json"), JSON.stringify({ schemaVersion: "1.0.0", chapters: [] }));
    const result = cli(["validate", join(dir, "bad.json")]);
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/pullRequest/);
  });

  it("prints the JSON schema", () => {
    const result = cli(["schema"]);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ title: "PR Story document" });
  });

  it("creates a config file once", () => {
    const dir = temp();
    expect(cli(["init"], dir).code).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, "pr-story.config.json"), "utf8")).ai.provider).toBe("anthropic");
    const again = cli(["init"], dir);
    expect(again.code).toBe(1);
    expect(again.stderr).toMatch(/already exists/);
  });

  it("explains how to use a bare number outside a repository, before any network call", () => {
    const result = cli(["generate", "42"], temp());
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/no GitHub repository was found here/);
  });
});
