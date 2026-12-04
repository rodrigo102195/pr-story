import { createHash } from "node:crypto";
import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it } from "vitest";
import { loadPlayerAssets, renderStoryHtml, serializeForScript } from "../../src/renderer/render.js";
import type { StoryDocument } from "../../src/schemas/story.js";
import { generateExample } from "../helpers.js";

let webhook: StoryDocument;
let notes: StoryDocument;

beforeAll(async () => {
  webhook = (await generateExample("webhook-retries")).story;
  notes = (await generateExample("notes-dry-run")).story;
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 15));

/** Boots a rendered story in jsdom with every network API replaced by a recorder. */
function boot(html: string, url = "https://reviewer.test/pr-story.html") {
  const network: string[] = [];
  const dom = new JSDOM(html, {
    url,
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      const w = window as unknown as Record<string, unknown>;
      w.fetch = (input: unknown) => {
        network.push(`fetch ${String(input)}`);
        return Promise.reject(new Error("offline"));
      };
      w.XMLHttpRequest = class {
        open(_method: string, target: string) {
          network.push(`xhr ${target}`);
        }
        send() {}
      };
      w.WebSocket = class {
        constructor(target: string) {
          network.push(`ws ${target}`);
        }
      };
      w.EventSource = w.WebSocket;
      (window.navigator as unknown as Record<string, unknown>).sendBeacon = (target: string) => {
        network.push(`beacon ${target}`);
        return false;
      };
    },
  });
  const { window } = dom;
  const $ = (selector: string) => window.document.querySelector(selector) as HTMLElement | null;
  const $$ = (selector: string) => [...window.document.querySelectorAll(selector)] as HTMLElement[];
  const key = async (k: string) => {
    window.document.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true }));
    await settle();
  };
  const go = async (hash: string) => {
    window.location.hash = hash;
    await settle();
  };
  return { dom, window, $, $$, key, go, network };
}

describe("standalone HTML", () => {
  it("inlines everything and allows no external resources", () => {
    const html = renderStoryHtml(webhook);
    const { window } = new JSDOM(html); // scripts not executed: inspect the static document
    const doc = window.document;
    expect(doc.querySelectorAll("script[src], iframe, object, embed, link[rel=stylesheet], link[rel=preload], link[rel=modulepreload]")).toHaveLength(0);
    expect([...doc.querySelectorAll("img[src], link[href]")].every((el) => (el.getAttribute("src") ?? el.getAttribute("href"))!.startsWith("data:"))).toBe(true);
    expect(doc.querySelector("style")!.textContent).not.toMatch(/@import|url\(/i);
  });

  it("ships a Content-Security-Policy that pins the inline code and forbids network access", () => {
    const html = renderStoryHtml(webhook);
    const doc = new JSDOM(html).window.document;
    const csp = doc.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute("content")!;
    const script = doc.querySelector("script:not([type])")!.textContent!;
    const style = doc.querySelector("style")!.textContent!;
    const hash = (s: string) => createHash("sha256").update(s, "utf8").digest("base64");
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain(`script-src 'sha256-${hash(script)}'`);
    expect(csp).toContain(`style-src 'sha256-${hash(style)}'`);
    expect(csp).not.toMatch(/connect-src|unsafe-inline|unsafe-eval|https?:/);
  });

  it("embeds the story so that hostile text cannot break out of the data block", () => {
    const evil = structuredClone(webhook);
    evil.pullRequest.title = '</script><script>window.__pwned = true</script><!--';
    evil.overview.problem = "<img src=x onerror=alert(1)> & \u2028";
    const html = renderStoryHtml(evil);
    const { window, $ } = boot(html);
    expect((window as unknown as Record<string, unknown>).__pwned).toBeUndefined();
    expect(window.document.querySelectorAll("script")).toHaveLength(2);
    const data = JSON.parse($("#pr-story-data")!.textContent!);
    expect(data.pullRequest.title).toBe(evil.pullRequest.title);
    expect($(".ps-overview .ps-h1")!.textContent).toBe(evil.pullRequest.title);
    expect(window.document.querySelector(".ps-card img")).toBeNull();
    expect(serializeForScript("</script>")).toBe('"\\u003c/script\\u003e"');
  });

  it("uses the identical player for every story", () => {
    const script = (html: string) => new JSDOM(html).window.document.querySelector("script:not([type])")!.textContent;
    const a = renderStoryHtml(webhook);
    const b = renderStoryHtml(notes);
    expect(script(a)).toBe(script(b));
    expect(script(a)).toBe(loadPlayerAssets().script);
    expect(a).not.toBe(b);
  });
});

describe("player in a browser environment", () => {
  it("renders the overview without any network access", async () => {
    const { $, $$, window, network } = boot(renderStoryHtml(webhook));
    await settle();
    expect($(".ps-overview .ps-h1")!.textContent).toBe(webhook.pullRequest.title);
    expect($$(".ps-path-list li")).toHaveLength(webhook.chapters.length);
    expect($$(".ps-chapter")).toHaveLength(webhook.chapters.length);
    expect(window.document.title).toContain("PR Story");
    expect(network).toEqual([]);
  });

  it("works from a file:// URL without storage", async () => {
    const { $, key, window } = boot(renderStoryHtml(notes), "file:///Users/someone/Downloads/pr-story-57.html");
    await settle();
    expect($(".ps-overview")).not.toBeNull();
    await key("ArrowRight");
    expect(window.location.hash).toBe("#/chapter/planning/operation-type");
  });

  it("walks the guided path with the keyboard, highlighting and explaining the active code", async () => {
    const { $, $$, key, window } = boot(renderStoryHtml(webhook));
    await settle();
    await key("ArrowRight");
    expect(window.location.hash).toBe("#/chapter/retry-contract/retry-config-schema");
    expect($(".ps-code-card.is-active")!.dataset.section).toBe("retry-config-schema");
    expect($(".ps-panel .ps-panel-h")!.textContent).toBe("Retry settings and their bounds");
    expect($(".ps-panel")!.textContent).toContain("Why this exists");
    expect($(".ps-step-count")!.textContent).toBe("Step 2 of 18");

    const rows = $$(".ps-code-card.is-active tr.ps-line");
    expect(rows.some((r) => r.classList.contains("is-add"))).toBe(true);
    expect(rows.filter((r) => r.classList.contains("in-range"))).toHaveLength(10);
    expect(rows.some((r) => r.classList.contains("is-focus"))).toBe(true);
    expect($(".ps-code-card.is-active .hl-keyword, .ps-code-card.is-active .hl-title")).not.toBeNull();

    await key("ArrowRight");
    expect($(".ps-code-card.is-active")!.dataset.section).toBe("retry-config-wiring");
    await key("]");
    expect(window.location.hash).toBe("#/chapter/retry-policy/backoff-delay");
    await key("[");
    expect(window.location.hash).toBe("#/chapter/retry-contract/retry-config-schema");
    await key("4");
    expect(window.location.hash).toBe("#/chapter/dead-letters");
    expect($(".ps-code-card.is-active")!.dataset.section).toBe("failure-details");
    await key("ArrowLeft");
    expect(window.location.hash).toBe("#/chapter/delivery-loop/abortable-sleep");
    expect($(".ps-chapter.is-done, .ps-chapter.is-started")).not.toBeNull();
  });

  it("shows whole files with diff markers and links back to the story", async () => {
    const { $, $$, go } = boot(renderStoryHtml(webhook));
    const worker = webhook.files.find((f) => f.path === "src/queue/worker.ts")!;
    await go(`#/file/${worker.id}/L31`);
    expect($("tr#L31")!.classList.contains("is-target")).toBe(true);
    expect($$(".ps-file-page tr.is-del").length).toBeGreaterThan(0);
    expect($$(".ps-file-page a.ps-marker").length).toBeGreaterThan(0);
    expect($(".ps-panel")!.textContent).toContain("Explained in");
    expect($(".ps-step-count")!.textContent).toBe("Free navigation");
  });

  it("tracks review checks and remembers them", async () => {
    const { $, $$, go, window } = boot(renderStoryHtml(webhook));
    await go("#/review");
    expect($$(".ps-review .ps-intent")).toHaveLength(webhook.reviewIntentions.length);
    const box = $(".ps-review input[data-intention='visibility-timeout']") as HTMLInputElement;
    box.click();
    await settle();
    const keys = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i)!);
    const key = keys.find((k) => k.startsWith("pr-story:") && k !== "pr-story:theme")!;
    expect(JSON.parse(window.localStorage.getItem(key)!).checked).toContain("visibility-timeout");
    expect($(".ps-progress-checks")!.textContent).toContain(`1 / ${webhook.reviewIntentions.length}`);
    expect($$(".ps-risk")).toHaveLength(webhook.risks.length);
    expect($(".ps-table")).not.toBeNull();
  });

  it("filters files, toggles theme and shows the shortcut help", async () => {
    const { $, $$, key, window } = boot(renderStoryHtml(webhook));
    await settle();
    const input = $("#ps-file-filter") as HTMLInputElement;
    input.value = "retry";
    input.dispatchEvent(new window.Event("input"));
    expect($$(".ps-files li a").map((a) => a.title.split(":")[0])).toEqual(expect.arrayContaining(["src/delivery/retry-policy.ts", "test/delivery/retry-policy.test.ts"]));
    expect($$(".ps-files li a")).toHaveLength(2);
    (window.document.activeElement as HTMLElement | null)?.blur();

    await key("t");
    expect(window.document.documentElement.dataset.theme).toMatch(/^(dark|light)$/);
    await key("?");
    expect($(".ps-overlay")).not.toBeNull();
    await key("Escape");
    expect($(".ps-overlay")).toBeNull();
  });

  it("falls back to the overview for stale links", async () => {
    const { $, go } = boot(renderStoryHtml(webhook));
    await go("#/chapter/does-not-exist");
    expect($(".ps-overview")).not.toBeNull();
  });

  it("refuses unsupported story versions with a readable message", async () => {
    const future = { ...structuredClone(webhook), schemaVersion: "2.0.0" };
    const { $ } = boot(renderStoryHtml(future as StoryDocument));
    expect($(".ps-fatal")!.textContent).toMatch(/version 1\.x/);
  });
});
