import { beforeAll, describe, expect, it } from "vitest";
import type { StoryDocument } from "../../src/schemas/story.js";
import { buildModel, type StoryModel } from "../../src/player/model.js";
import { actionForKey } from "../../src/player/navigation/keyboard.js";
import { formatRoute, parseHash, type Route } from "../../src/player/navigation/router.js";
import { buildSteps, chapterStep, nextStep, previousStep, progress, stepIndexForRoute } from "../../src/player/navigation/steps.js";
import { generateExample } from "../helpers.js";

let story: StoryDocument;
let model: StoryModel;

beforeAll(async () => {
  story = (await generateExample("webhook-retries")).story;
  model = buildModel(story);
});

describe("routes", () => {
  it.each<Route>([
    { view: "overview" },
    { view: "review" },
    { view: "chapter", chapterId: "delivery-loop", sectionId: null },
    { view: "chapter", chapterId: "delivery-loop", sectionId: "attempt-loop" },
    { view: "file", fileId: "src-queue-worker-ts", line: 31 },
    { view: "file", fileId: "src-queue-worker-ts", line: null },
  ])("round-trips %o", (route) => {
    expect(parseHash(formatRoute(route))).toEqual(route);
  });

  it("falls back to the overview for unknown hashes", () => {
    expect(parseHash("")).toEqual({ view: "overview" });
    expect(parseHash("#/nonsense/1")).toEqual({ view: "overview" });
  });
});

describe("guided steps", () => {
  it("walks overview → every section in reading order → review", () => {
    const steps = buildSteps(model);
    const sections = story.chapters.flatMap((c) => c.sections.map((s) => `s:${s.id}`));
    expect(steps.map((s) => s.key)).toEqual(["overview", ...sections, "review"]);
  });

  it("maps routes to steps; file views are outside the path", () => {
    const steps = buildSteps(model);
    expect(stepIndexForRoute(steps, model, { view: "overview" })).toBe(0);
    expect(stepIndexForRoute(steps, model, { view: "chapter", chapterId: "retry-policy", sectionId: null })).toBe(3);
    expect(stepIndexForRoute(steps, model, { view: "chapter", chapterId: "retry-policy", sectionId: "decide-retry" })).toBe(5);
    expect(stepIndexForRoute(steps, model, { view: "file", fileId: "x", line: null })).toBeNull();
    expect(stepIndexForRoute(steps, model, { view: "review" })).toBe(steps.length - 1);
  });

  it("moves forward and back, resuming from the last step after free navigation", () => {
    const steps = buildSteps(model);
    expect(nextStep(steps, 0, 0)?.key).toBe("s:retry-config-schema");
    expect(previousStep(steps, 0, 0)).toBeNull();
    expect(nextStep(steps, steps.length - 1, 0)).toBeNull();
    // On a file view (current = null), next/previous continue from the last guided step.
    expect(nextStep(steps, null, 4)?.key).toBe(steps[5]!.key);
    expect(previousStep(steps, null, 4)?.key).toBe(steps[4]!.key);
  });

  it("jumps between chapters", () => {
    const steps = buildSteps(model);
    expect(chapterStep(steps, model, 1, 1)?.key).toBe("s:backoff-delay");
    expect(chapterStep(steps, model, 4, -1)?.key).toBe("s:retry-config-schema");
    expect(chapterStep(steps, model, 0, 1)?.key).toBe("s:retry-config-schema");
    expect(chapterStep(steps, model, steps.length - 2, 1)?.key).toBe("review");
  });

  it("measures progress over visited steps", () => {
    const steps = buildSteps(model);
    expect(progress(steps, new Set(["overview", "s:backoff-delay", "unrelated"]))).toEqual({ visited: 2, total: steps.length, ratio: 2 / steps.length });
  });
});

describe("model", () => {
  it("labels sections by chapter and section number and indexes them by file", () => {
    expect(model.sections.get("decide-retry")?.label).toBe("2.3");
    const deliverFile = story.files.find((f) => f.path === "src/delivery/deliver.ts")!;
    expect(model.sectionsByFile.get(deliverFile.id)?.map((s) => s.label)).toEqual(["3.1", "3.2", "3.3"]);
    expect(model.fileOrder.at(-1)?.status).toBe("context");
  });
});

describe("keyboard", () => {
  it("maps keys to actions", () => {
    expect(actionForKey({ key: "ArrowRight" })).toBe("next");
    expect(actionForKey({ key: "k" })).toBe("previous");
    expect(actionForKey({ key: "]" })).toBe("next-chapter");
    expect(actionForKey({ key: "3" })).toEqual({ chapter: 2 });
    expect(actionForKey({ key: "?" })).toBe("help");
  });

  it("leaves modified keys and typing alone, but always handles Escape", () => {
    expect(actionForKey({ key: "c", metaKey: true })).toBeNull();
    const input = { tagName: "INPUT", isContentEditable: false } as unknown as EventTarget;
    expect(actionForKey({ key: "j", target: input })).toBeNull();
    expect(actionForKey({ key: "Escape", target: input })).toBe("escape");
  });
});
