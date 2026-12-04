import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { Command, InvalidArgumentError, Option } from "commander";
import { CONFIG_FILE_NAMES, ConfigError, defaultConfig, loadConfig, type ConfigInput, type DeepPartial } from "../config/config.js";
import { FixtureProvider } from "../generator/ai/fixture.js";
import { AIProviderError, type TokenUsage } from "../generator/ai/provider.js";
import { availableProviders, createProvider } from "../generator/ai/registry.js";
import { GitHubClient, GitHubError, resolveGitHubToken } from "../generator/github/client.js";
import { apiUrlForHost, detectRepository, parsePullRequestRef, PullRequestRefError } from "../generator/github/pr-ref.js";
import { FixturePullRequestSource, GitHubPullRequestSource } from "../generator/github/source.js";
import type { PullRequestSource } from "../generator/github/types.js";
import { consoleLogger, redact } from "../generator/logger.js";
import { generateStory, StoryGenerationError } from "../generator/story/pipeline.js";
import { loadPlayerAssets, PlayerAssetsError, renderStoryHtml } from "../renderer/render.js";
import { storyJsonSchema } from "../schemas/json-schema.js";
import { formatIssues, validateStoryDocument } from "../schemas/validate.js";
import { VERSION } from "../version.js";
import { openInBrowser } from "./open.js";

interface GenerateFlags {
  out?: string;
  open?: boolean;
  config?: string;
  provider?: string;
  model?: string;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  verify: boolean;
  expand: boolean;
  instructions?: string;
  githubFixture?: string;
  aiFixture?: string;
  verbose?: boolean;
}

function fileNameFor(template: string, ref: { owner: string; repo: string; number: number }): string {
  return template.replace(/\{owner\}/g, ref.owner).replace(/\{repo\}/g, ref.repo).replace(/\{number\}/g, String(ref.number));
}

function formatUsage(usage: TokenUsage): string {
  return `${usage.requests} requests · ${usage.inputTokens.toLocaleString()} in · ${usage.outputTokens.toLocaleString()} out · ${usage.cacheReadTokens.toLocaleString()} cache read · ${usage.cacheWriteTokens.toLocaleString()} cache write`;
}

function readStoryFile(path: string): unknown {
  if (!existsSync(path)) throw new Error(`File not found: ${path}`);
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${(error as Error).message}`);
  }
}

function display(path: string): string {
  const rel = relative(process.cwd(), path);
  return rel && !rel.startsWith("..") ? rel : path;
}

async function runGenerate(prArg: string, flags: GenerateFlags): Promise<void> {
  const cwd = process.cwd();
  const logger = consoleLogger({ verbose: Boolean(flags.verbose) });
  const overrides: DeepPartial<ConfigInput> = {
    ai: { provider: flags.provider, model: flags.model, effort: flags.effort },
    analysis: {
      verify: flags.verify === false ? false : undefined,
      contextExpansion: flags.expand === false ? false : undefined,
      instructions: flags.instructions,
    },
    output: { directory: flags.out, open: flags.open },
  };
  const { config, path: configPath } = loadConfig({ cwd, path: flags.config, overrides });
  logger.debug(configPath ? `config: ${configPath}` : "config: defaults (no config file found)");

  // Fail before spending tokens if the player bundle is missing.
  const assets = loadPlayerAssets();

  let source: PullRequestSource;
  if (flags.githubFixture) {
    source = FixturePullRequestSource.fromFile(resolve(cwd, flags.githubFixture));
  } else {
    const repository = /^#?\d+$/.test(prArg.trim()) ? await detectRepository(cwd) : null;
    const ref = parsePullRequestRef(prArg, repository);
    const { token, source: tokenSource } = await resolveGitHubToken({ tokenEnv: config.github.tokenEnv, useGhCli: config.github.useGhCli, host: ref.host });
    logger.debug(`GitHub auth: ${tokenSource}`);
    if (!token) logger.warn("No GitHub token found: using unauthenticated requests (public repositories only, 60 requests per hour).");
    const client = new GitHubClient({ apiUrl: apiUrlForHost(ref.host, config.github.apiUrl), token, userAgent: `pr-story/${VERSION}` });
    source = new GitHubPullRequestSource(client, ref, config.analysis.maxFileBytes);
  }

  const provider = flags.aiFixture ? new FixtureProvider(resolve(cwd, flags.aiFixture)) : createProvider(config.ai.provider, { config, env: process.env });
  logger.debug(`AI: ${provider.name} · ${provider.model}`);

  const started = Date.now();
  const result = await generateStory({ source, provider, config, logger });
  const { story } = result;

  const outDir = resolve(cwd, config.output.directory);
  mkdirSync(outDir, { recursive: true });
  const htmlPath = join(outDir, fileNameFor(config.output.fileName, story.pullRequest));
  writeFileSync(htmlPath, renderStoryHtml(story, assets));
  let jsonPath: string | null = null;
  if (config.output.writeJson) {
    jsonPath = htmlPath.replace(/\.html?$/i, "") + ".json";
    writeFileSync(jsonPath, `${JSON.stringify(story, null, 2)}\n`);
  }

  logger.step("Done");
  logger.info(`${story.chapters.length} chapters · ${story.chapters.reduce((n, c) => n + c.sections.length, 0)} code sections · ${story.reviewIntentions.length} review checks · ${story.risks.length} risks`);
  for (const check of story.quality.checks.filter((c) => c.status !== "pass")) logger.warn(`${check.name}: ${check.detail}`);
  for (const [stage, usage] of Object.entries(result.usageByStage)) logger.debug(`${stage}: ${formatUsage(usage)}`);
  logger.info(`Tokens: ${formatUsage(result.usage)}`);
  logger.info(`Time: ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.log(display(htmlPath));
  if (jsonPath) logger.info(`Story data: ${display(jsonPath)}`);

  if (config.output.open && !(await openInBrowser(htmlPath))) logger.warn("Could not open a browser; open the file manually.");
}

async function runRender(input: string, flags: { output?: string; open?: boolean }): Promise<void> {
  const path = resolve(process.cwd(), input);
  const result = validateStoryDocument(readStoryFile(path));
  if (!result.ok) throw new Error(`${display(path)} is not a valid PR Story document:\n${formatIssues(result.issues)}`);
  const out = flags.output ? resolve(process.cwd(), flags.output) : join(dirname(path), `${basename(path).replace(/\.json$/i, "")}.html`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, renderStoryHtml(result.story));
  console.log(display(out));
  if (flags.open && !(await openInBrowser(out))) console.error("Could not open a browser; open the file manually.");
}

function runValidate(input: string): void {
  const path = resolve(process.cwd(), input);
  const result = validateStoryDocument(readStoryFile(path));
  if (!result.ok) {
    console.error(`✗ ${display(path)} has ${result.issues.length} problem${result.issues.length === 1 ? "" : "s"}:\n${formatIssues(result.issues, 100)}`);
    process.exitCode = 1;
    return;
  }
  const s = result.story;
  console.log(`✓ ${display(path)} is a valid PR Story document (schema ${s.schemaVersion}): ${s.chapters.length} chapters, ${s.files.length} files, ${s.reviewIntentions.length} review checks.`);
}

function runInit(flags: { force?: boolean }): void {
  const path = resolve(process.cwd(), CONFIG_FILE_NAMES[0]);
  if (existsSync(path) && !flags.force) throw new Error(`${display(path)} already exists (use --force to overwrite).`);
  const { ai, analysis, output } = defaultConfig();
  const config = {
    ai: { provider: ai.provider, model: ai.model, effort: ai.effort },
    analysis: { includeTests: analysis.includeTests, includeRelatedFiles: analysis.includeRelatedFiles, verify: analysis.verify, instructions: "" },
    output: { directory: output.directory, open: output.open },
  };
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  console.log(`Created ${display(path)}. See docs/configuration.md for every option.`);
}

function choice<T extends string>(values: readonly T[]) {
  return (value: string): T => {
    if (!values.includes(value as T)) throw new InvalidArgumentError(`Expected one of: ${values.join(", ")}.`);
    return value as T;
  };
}

export function buildProgram(): Command {
  const program = new Command()
    .name("pr-story")
    .description("Turn a pull request into a guided, self-contained code review story.")
    .version(VERSION)
    .showHelpAfterError();

  program
    .command("generate")
    .description("Analyze a pull request with AI and write a standalone HTML review story.")
    .argument("<pull-request>", "URL (https://github.com/owner/repo/pull/123), owner/repo#123, or a number inside a clone")
    .option("-o, --out <dir>", "output directory")
    .option("--open", "open the result in the default browser")
    .option("-c, --config <file>", "config file (default: nearest pr-story.config.json)")
    .option("--provider <name>", `AI provider (${availableProviders().join(", ")})`)
    .option("--model <model>", "model id for the AI provider")
    .addOption(new Option("--effort <level>", "reasoning effort").argParser(choice(["low", "medium", "high", "xhigh", "max"] as const)))
    .option("--instructions <text>", "extra guidance for the narrator")
    .option("--no-verify", "skip the AI fact-check pass")
    .option("--no-expand", "skip the AI context-expansion pass")
    .addOption(new Option("--github-fixture <file>", "read the pull request from a recorded fixture").hideHelp())
    .addOption(new Option("--ai-fixture <dir>", "replay recorded AI responses").hideHelp())
    .option("-v, --verbose", "detailed logs")
    .action((pr: string, flags: GenerateFlags) => runGenerate(pr, flags));

  program
    .command("render")
    .description("Render an existing story JSON file with the player (no AI, no network).")
    .argument("<story.json>")
    .option("-o, --output <file>", "output HTML file (default: next to the JSON)")
    .option("--open", "open the result in the default browser")
    .action(runRender);

  program.command("validate").description("Validate a story JSON file against the schema and its cross references.").argument("<story.json>").action(runValidate);

  program
    .command("schema")
    .description("Print the story JSON Schema.")
    .action(() => console.log(JSON.stringify(storyJsonSchema(), null, 2)));

  program.command("init").description(`Create ${CONFIG_FILE_NAMES[0]} with the main options.`).option("--force", "overwrite an existing file").action(runInit);

  return program;
}

export async function run(argv: string[]): Promise<void> {
  try {
    await buildProgram().parseAsync(argv);
  } catch (error) {
    const known =
      error instanceof ConfigError ||
      error instanceof PullRequestRefError ||
      error instanceof GitHubError ||
      error instanceof AIProviderError ||
      error instanceof StoryGenerationError ||
      error instanceof PlayerAssetsError;
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\n✗ ${redact(message)}`);
    if (!known && error instanceof Error && error.stack && process.env.PR_STORY_DEBUG) console.error(redact(error.stack));
    process.exitCode = 1;
  }
}
