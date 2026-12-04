// Regenerates the bundled examples offline: recorded GitHub data + recorded AI responses
// → the real pipeline → story.json + a standalone HTML file per example.
import { mkdirSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { defaultConfig } from "../src/config/config.js";
import { FixtureProvider } from "../src/generator/ai/fixture.js";
import { FixturePullRequestSource } from "../src/generator/github/source.js";
import { consoleLogger } from "../src/generator/logger.js";
import { generateStory } from "../src/generator/story/pipeline.js";
import { renderStoryHtml } from "../src/renderer/render.js";
// @ts-expect-error: plain ESM build scripts without type declarations
import { buildFixture } from "./build-fixture.mjs";
// @ts-expect-error: plain ESM build scripts without type declarations
import { buildPlayer } from "./build-player.mjs";

const examples = join(import.meta.dirname, "..", "examples");
await buildPlayer();

for (const name of readdirSync(examples)) {
  const dir = join(examples, name);
  if (!existsSync(join(dir, "meta.json"))) continue;
  buildFixture(dir);
  const { story } = await generateStory({
    source: FixturePullRequestSource.fromFile(join(dir, "github.json")),
    provider: new FixtureProvider(join(dir, "ai"), "recorded example"),
    config: defaultConfig(),
    logger: consoleLogger({ verbose: false }),
    now: () => new Date("2026-12-01T12:00:00Z"),
  });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "story.json"), `${JSON.stringify(story, null, 2)}\n`);
  writeFileSync(join(dir, `pr-story-${story.pullRequest.number}.html`), renderStoryHtml(story));
  console.log(`✓ examples/${name}/pr-story-${story.pullRequest.number}.html`);
}
