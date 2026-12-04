import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defaultConfig, type Config } from "../src/config/config.js";
import { FixtureProvider } from "../src/generator/ai/fixture.js";
import { FixturePullRequestSource, type PullRequestFixture } from "../src/generator/github/source.js";
import { silentLogger } from "../src/generator/logger.js";
import { generateStory } from "../src/generator/story/pipeline.js";

export const ROOT = join(import.meta.dirname, "..");
export const EXAMPLES = join(ROOT, "examples");
export const FIXED_NOW = () => new Date("2026-12-01T12:00:00Z");

export function exampleFixture(name: string): PullRequestFixture {
  return JSON.parse(readFileSync(join(EXAMPLES, name, "github.json"), "utf8")) as PullRequestFixture;
}

export function testConfig(overrides: (config: Config) => void = () => {}): Config {
  const config = defaultConfig();
  overrides(config);
  return config;
}

export async function generateExample(name: string, config: Config = testConfig()) {
  return generateStory({
    source: new FixturePullRequestSource(exampleFixture(name)),
    provider: new FixtureProvider(join(EXAMPLES, name, "ai")),
    config,
    logger: silentLogger,
    now: FIXED_NOW,
  });
}
