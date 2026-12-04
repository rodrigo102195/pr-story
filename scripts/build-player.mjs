// Bundles the player into two files (JS + CSS) that the renderer inlines into every story.
import { build } from "esbuild";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outdir = join(root, "dist", "player");
mkdirSync(outdir, { recursive: true });

export async function buildPlayer({ minify = true } = {}) {
  await build({
    entryPoints: [join(root, "src/player/main.ts")],
    outfile: join(outdir, "player.js"),
    bundle: true,
    format: "iife",
    platform: "browser",
    target: ["es2020", "chrome100", "firefox100", "safari15"],
    minify,
    legalComments: "none",
    logLevel: "warning",
  });
  await build({
    entryPoints: [join(root, "src/player/styles/player.css")],
    outfile: join(outdir, "player.css"),
    bundle: true,
    minify,
    logLevel: "warning",
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await buildPlayer();
  console.log(`player built in ${outdir}`);
}
