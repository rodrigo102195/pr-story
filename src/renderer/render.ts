/**
 * Renders a StoryDocument into one self-contained HTML file: the shared player (JS + CSS),
 * the story data, and a strict Content-Security-Policy that forbids every network request.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { StoryDocument } from "../schemas/story.js";
import { VERSION } from "../version.js";

export interface PlayerAssets {
  script: string;
  style: string;
  template: string;
}

export class PlayerAssetsError extends Error {
  override name = "PlayerAssetsError";
}

/** Walks up from this module to the package root (the directory holding templates/). */
export function packageRoot(from = dirname(fileURLToPath(import.meta.url))): string {
  let dir = from;
  for (;;) {
    if (existsSync(join(dir, "templates", "player.html")) && existsSync(join(dir, "package.json"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new PlayerAssetsError("Cannot locate the PR Story package root (templates/player.html).");
    dir = parent;
  }
}

export function loadPlayerAssets(root = packageRoot()): PlayerAssets {
  const scriptPath = join(root, "dist", "player", "player.js");
  const stylePath = join(root, "dist", "player", "player.css");
  if (!existsSync(scriptPath) || !existsSync(stylePath)) {
    throw new PlayerAssetsError(`The player bundle is missing (${scriptPath}). Run \`npm run build\` first.`);
  }
  return {
    script: readFileSync(scriptPath, "utf8"),
    style: readFileSync(stylePath, "utf8"),
    template: readFileSync(join(root, "templates", "player.html"), "utf8"),
  };
}

/** JSON that is safe inside a <script> element: no "</script", no HTML comment openers, no JS line separators. */
export function serializeForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("base64");
}

/** Inline code must not close its own element. */
function guardInline(code: string, tag: "script" | "style"): string {
  return code.replace(new RegExp(`</(${tag})`, "gi"), "<\\/$1");
}

const FAVICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#5145cd"/><path d="M9 9h9a5 5 0 0 1 0 10h-5v4H9z" fill="none" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/><circle cx="23" cy="23" r="2.5" fill="#fff"/></svg>',
  );

export function renderStoryHtml(story: StoryDocument, assets: PlayerAssets = loadPlayerAssets()): string {
  const script = guardInline(assets.script, "script");
  const style = guardInline(assets.style, "style");
  const csp = [
    "default-src 'none'",
    `script-src 'sha256-${sha256(script)}'`,
    `style-src 'sha256-${sha256(style)}'`,
    "img-src data:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  const title = `${story.pullRequest.title} · ${story.pullRequest.owner}/${story.pullRequest.repo}#${story.pullRequest.number} · PR Story`;

  // Function replacements: inserted text is never interpreted as a replacement pattern.
  const values: Record<string, string> = {
    CSP: csp,
    GENERATOR: `pr-story ${VERSION}`,
    TITLE: escapeHtml(title),
    FAVICON: FAVICON,
    STYLE: style,
    DATA: serializeForScript(story),
    SCRIPT: script,
  };
  return assets.template.replace(/\{\{([A-Z]+)\}\}/g, (match, key: string) => values[key] ?? match);
}
