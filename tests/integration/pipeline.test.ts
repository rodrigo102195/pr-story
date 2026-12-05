import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ScriptedProvider } from "../../src/generator/ai/fixture.js";
import { AIProviderError } from "../../src/generator/ai/provider.js";
import { FixturePullRequestSource } from "../../src/generator/github/source.js";
import { silentLogger } from "../../src/generator/logger.js";
import { generateStory } from "../../src/generator/story/pipeline.js";
import { validateStoryDocument } from "../../src/schemas/validate.js";
import { EXAMPLES, exampleFixture, FIXED_NOW, generateExample, testConfig } from "../helpers.js";
import { readFileSync } from "node:fs";

const recorded = (name: string, stage: string) => JSON.parse(readFileSync(join(EXAMPLES, name, "ai", `${stage}.json`), "utf8"));

describe("generateStory with recorded responses", () => {
  it("produces a valid story whose code comes from the snapshot, not the model", async () => {
    const { story, context } = await generateExample("webhook-retries");
    expect(validateStoryDocument(story).ok).toBe(true);
    expect(story.chapters.map((c) => c.id)).toEqual(["retry-contract", "retry-policy", "delivery-loop", "dead-letters", "shutdown", "tests"]);

    const deliver = story.files.find((f) => f.path === "src/delivery/deliver.ts")!;
    const head = exampleFixture("webhook-retries").contents.head["src/delivery/deliver.ts"]!;
    expect(deliver.content.segments[0]!.lines.join("\n") + "\n").toBe(head);
    expect(deliver.diff!.added.length).toBeGreaterThan(0);
    expect(deliver.links.source).toBe("https://github.com/prstory-sample-org/hookshot/blob/9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b/src/delivery/deliver.ts");

    const section = story.chapters[2]!.sections.find((s) => s.id === "attempt-loop")!;
    expect(section.links.source).toMatch(/deliver\.ts#L28-L65$/);
    expect(section.links.diff).toMatch(/pull\/142\/files#diff-[0-9a-f]{64}R28-R65$/);

    // Context files appear only when the story refers to them.
    expect(story.files.filter((f) => f.status === "context").map((f) => f.path).sort()).toEqual(["src/http/client.ts", "src/index.ts", "src/queue/job-queue.ts"]);
    expect(context.related.map((f) => f.path)).toContain("src/index.ts"); // requested during the explore stage
  });

  it("applies fact-check corrections and records what it could not see", async () => {
    const { story } = await generateExample("webhook-retries");
    const workerLoop = story.chapters.find((c) => c.id === "shutdown")!.sections.find((s) => s.id === "worker-loop")!;
    expect(workerLoop.explanation.how).toMatch(/still completed normally/);
    const checks = Object.fromEntries(story.quality.checks.map((c) => [c.name, c.status]));
    expect(checks).toMatchObject({ Schema: "pass", References: "pass", Coverage: "pass", Grounding: "pass", "Fact-check": "warn", Context: "warn" });
    const limits = story.uncertainties.filter((u) => u.kind === "context-limit").map((u) => u.statement);
    expect(limits.join(" ")).toMatch(/src\/queue\/redis-queue\.ts was requested/);
  });

  it("follows the methodology stages in order and caches the shared context", async () => {
    const provider = new ScriptedProvider({
      explore: [recorded("notes-dry-run", "explore")],
      analyze: [recorded("notes-dry-run", "analyze")],
      compose: [recorded("notes-dry-run", "compose")],
      verify: [recorded("notes-dry-run", "verify")],
    });
    const result = await generateStory({ source: new FixturePullRequestSource(exampleFixture("notes-dry-run")), provider, config: testConfig(), logger: silentLogger, now: FIXED_NOW });
    expect(provider.requests.map((r) => r.stage)).toEqual(["explore", "analyze", "compose", "verify"]);
    const [, analyze, compose, verify] = provider.requests;
    expect(analyze!.blocks[0]!.cache).toBe(true);
    expect(compose!.blocks[0]!.text).toBe(analyze!.blocks[0]!.text);
    expect(verify!.blocks[0]!.text).toBe(analyze!.blocks[0]!.text);
    expect(compose!.blocks[1]!.text).toContain("<analysis>");
    expect(analyze!.blocks[0]!.text).toContain('<changed_file path="notesync/sync/plan.py" status="added"');
    expect(analyze!.blocks[0]!.text).toMatch(/related_file path="notesync\/local\.py"/);
    expect(result.usage.requests).toBe(4);
    expect(result.story.generator).toMatchObject({ generatedAt: "2026-12-01T12:00:00.000Z", ai: { provider: "scripted" } });
  });

  it("asks the model to repair bad references, then sanitizes what remains", async () => {
    const compose = recorded("notes-dry-run", "compose");
    const broken = structuredClone(compose);
    broken.chapters[0].sections[1].endLine = 400;
    broken.chapters[0].sections[1].path = "notesync/sync/planner.py";
    const stillBroken = structuredClone(compose);
    stillBroken.chapters[0].sections[1].endLine = 400;
    const provider = new ScriptedProvider({ analyze: [recorded("notes-dry-run", "analyze")], compose: [broken], repair: [stillBroken] });
    const config = testConfig((c) => {
      c.analysis.contextExpansion = false;
      c.analysis.verify = false;
    });
    const { story, warnings } = await generateStory({ source: new FixturePullRequestSource(exampleFixture("notes-dry-run")), provider, config, logger: silentLogger, now: FIXED_NOW });
    const repair = provider.requests.find((r) => r.stage === "repair")!;
    expect(repair.blocks.at(-1)!.text).toMatch(/notesync\/sync\/planner\.py" is not a file in the context/);
    const buildPlan = story.chapters[0]!.sections[1]!;
    expect([buildPlan.startLine, buildPlan.endLine]).toEqual([20, 38]);
    expect(warnings.join(" ")).toMatch(/Adjusted section/);
    expect(story.quality.checks.find((c) => c.name === "References")!.status).toBe("warn");
    expect(story.quality.checks.find((c) => c.name === "Fact-check")!.detail).toMatch(/Skipped/);
  });

  it("retries once when the output does not match the schema, with the errors as feedback", async () => {
    const provider = new ScriptedProvider({
      analyze: [{ objective: "not an object" }, recorded("notes-dry-run", "analyze")],
      compose: [recorded("notes-dry-run", "compose")],
    });
    const config = testConfig((c) => {
      c.analysis.contextExpansion = false;
      c.analysis.verify = false;
    });
    await generateStory({ source: new FixturePullRequestSource(exampleFixture("notes-dry-run")), provider, config, logger: silentLogger });
    const analyzeRequests = provider.requests.filter((r) => r.stage === "analyze");
    expect(analyzeRequests).toHaveLength(2);
    expect(analyzeRequests[1]!.blocks.at(-1)!.text).toMatch(/did not satisfy the required schema/);
  });

  it("surfaces provider failures as typed errors", async () => {
    const provider = new ScriptedProvider({ explore: [new AIProviderError("declined", "refusal")] });
    await expect(
      generateStory({ source: new FixturePullRequestSource(exampleFixture("notes-dry-run")), provider, config: testConfig(), logger: silentLogger }),
    ).rejects.toMatchObject({ kind: "refusal" });
  });

  it("produces different stories from the same pipeline for different pull requests", async () => {
    const a = (await generateExample("webhook-retries")).story;
    const b = (await generateExample("notes-dry-run")).story;
    expect(a.files.map((f) => f.language)).toContain("typescript");
    expect(b.files.map((f) => f.language)).toContain("python");
    expect(a.overview.headline).not.toBe(b.overview.headline);
  });
});
