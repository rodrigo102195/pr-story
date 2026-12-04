/** Player entry point: reads the embedded story and starts the app. */
import type { StoryDocument } from "../schemas/story.js";
import { PlayerApp } from "./app.js";
import { h } from "./dom.js";

function fail(root: HTMLElement, message: string): void {
  root.replaceChildren(
    h("div", { class: "ps-fatal" }, h("h1", null, "This PR Story cannot be displayed"), h("p", null, message)),
  );
}

export function boot(doc: Document = document): PlayerApp | null {
  const root = doc.getElementById("app");
  if (!root) return null;
  const data = doc.getElementById("pr-story-data");
  let story: StoryDocument;
  try {
    story = JSON.parse(data?.textContent ?? "") as StoryDocument;
  } catch {
    fail(root, "The embedded story data is missing or is not valid JSON.");
    return null;
  }
  if (!/^1\./.test(story.schemaVersion ?? "") || !Array.isArray(story.chapters) || !Array.isArray(story.files)) {
    fail(root, `Unsupported story format (schema version ${String(story.schemaVersion)}). This player understands version 1.x.`);
    return null;
  }
  const app = new PlayerApp(root, story);
  app.start();
  return app;
}

boot();
