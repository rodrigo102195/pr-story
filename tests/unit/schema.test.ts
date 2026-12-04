import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { storyJsonSchema } from "../../src/schemas/json-schema.js";
import type { StoryDocument } from "../../src/schemas/story.js";
import { formatIssues, rangeIsEmbedded, validateStoryDocument } from "../../src/schemas/validate.js";
import { VERSION } from "../../src/version.js";
import { generateExample, ROOT } from "../helpers.js";

let story: StoryDocument;
beforeAll(async () => {
  story = (await generateExample("webhook-retries")).story;
});

const clone = () => structuredClone(story);

describe("story schema", () => {
  it("accepts a generated story", () => {
    expect(validateStoryDocument(story)).toMatchObject({ ok: true, issues: [] });
  });

  it("accepts the committed example stories", () => {
    for (const name of ["webhook-retries", "notes-dry-run"]) {
      const json = JSON.parse(readFileSync(join(ROOT, "examples", name, "story.json"), "utf8"));
      expect(validateStoryDocument(json).issues).toEqual([]);
    }
  });

  it("reports structural problems with their path", () => {
    const bad = clone() as unknown as Record<string, unknown>;
    delete bad.overview;
    (bad.chapters as { id: string }[])[0]!.id = "Not A Slug";
    const result = validateStoryDocument(bad);
    expect(result.ok).toBe(false);
    const paths = result.issues.map((i) => i.path);
    expect(paths).toContain("overview");
    expect(paths).toContain("chapters[0].id");
  });

  it("rejects unsupported schema versions", () => {
    const result = validateStoryDocument({ ...clone(), schemaVersion: "2.0.0" });
    expect(result.issues[0]).toMatchObject({ path: "schemaVersion" });
  });

  it("checks cross references", () => {
    const bad = clone();
    bad.chapters[0]!.sections[0]!.fileId = "missing-file";
    bad.chapters[1]!.sections[0]!.endLine = 10_000;
    bad.readingOrder = bad.readingOrder.slice(1);
    bad.reviewIntentions[0]!.chapterIds.push("nope");
    bad.chapters[2]!.sections[0]!.focus = [{ start: 1, end: 2 }];
    const result = validateStoryDocument(bad);
    const text = formatIssues(result.issues, 100);
    expect(text).toMatch(/unknown file id "missing-file"/);
    expect(text).toMatch(/exceeds src\/delivery\/retry-policy\.ts/);
    expect(text).toMatch(/missing from the reading order/);
    expect(text).toMatch(/unknown chapter id "nope"/);
    expect(text).toMatch(/focus range must sit inside/);
  });

  it("knows which lines are embedded", () => {
    const segments = [{ start: 1, lines: ["a", "b"] }, { start: 10, lines: ["x"] }];
    expect(rangeIsEmbedded(segments, 1, 2)).toBe(true);
    expect(rangeIsEmbedded(segments, 2, 10)).toBe(false);
    expect(rangeIsEmbedded(segments, 10, 10)).toBe(true);
  });

  it("keeps the published JSON Schema in sync with the source schema", () => {
    const committed = JSON.parse(readFileSync(join(ROOT, "src/schemas/story.schema.json"), "utf8"));
    expect(committed).toEqual(storyJsonSchema());
  });

  it("keeps the version constant in sync with package.json", () => {
    expect(JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version).toBe(VERSION);
  });
});
