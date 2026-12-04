/**
 * Project configuration: schema, defaults and loading.
 *
 * Precedence (highest first): CLI flags > config file > defaults.
 * Secrets never live in the config file: it only names the environment variables that hold them.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";

export const CONFIG_FILE_NAMES = ["pr-story.config.json", ".pr-story.json"] as const;

export const ConfigSchema = z
  .object({
    $schema: z.string().optional(),
    ai: z
      .object({
        provider: z.string().default("anthropic").describe("AI provider id. Built in: anthropic."),
        model: z.string().default("claude-opus-5-5"),
        effort: z.enum(["low", "medium", "high", "xhigh", "max"]).default("high"),
        maxOutputTokens: z.number().int().min(1024).default(64000),
        apiKeyEnv: z.string().default("ANTHROPIC_API_KEY").describe("Environment variable holding the API key, if one is used."),
        baseUrl: z.string().url().optional().describe("Override the provider API endpoint (proxies, gateways)."),
        maxRetries: z.number().int().min(0).max(10).default(3).describe("Transport retries for rate limits, overload and network errors."),
        maxOutputRetries: z.number().int().min(0).max(3).default(1).describe("Retries when the model returns output that fails validation."),
        refusalFallback: z.boolean().default(true).describe("Anthropic: let the API retry a declined request on its recommended fallback model."),
        timeoutMs: z.number().int().min(10_000).default(15 * 60 * 1000),
      })
      .prefault({}),
    github: z
      .object({
        apiUrl: z.string().url().default("https://api.github.com"),
        tokenEnv: z.array(z.string()).default(["GITHUB_TOKEN", "GH_TOKEN"]),
        useGhCli: z.boolean().default(true).describe("Fall back to `gh auth token` when no token variable is set."),
      })
      .prefault({}),
    analysis: z
      .object({
        includeTests: z.boolean().default(true),
        includeRelatedFiles: z.boolean().default(true),
        contextExpansion: z.boolean().default(true).describe("Let the AI request additional repository files before analysis."),
        maxRequestedFiles: z.number().int().min(0).max(50).default(12),
        maxRelatedFiles: z.number().int().min(0).max(100).default(20),
        maxContextTokens: z.number().int().min(10_000).default(300_000),
        maxFileBytes: z.number().int().min(1_000).default(250_000),
        verify: z.boolean().default(true).describe("Run the AI fact-check pass over the composed story."),
        maxRepairAttempts: z.number().int().min(0).max(3).default(1),
        exclude: z
          .array(z.string())
          .default([
            "**/package-lock.json",
            "**/yarn.lock",
            "**/pnpm-lock.yaml",
            "**/*.lock",
            "**/*.min.js",
            "**/*.map",
            "**/dist/**",
            "**/vendor/**",
            "**/node_modules/**",
            "**/*.snap",
          ])
          .describe("Glob patterns for changed files that are listed but not analyzed in depth."),
        instructions: z.string().default("").describe("Extra guidance for the narrator, e.g. team conventions to check."),
      })
      .prefault({}),
    output: z
      .object({
        directory: z.string().default("./pr-story-output"),
        fileName: z.string().default("pr-story-{number}.html").describe("Supports {owner}, {repo}, {number}."),
        writeJson: z.boolean().default(true),
        open: z.boolean().default(false),
        maxEmbeddedFileLines: z.number().int().min(100).default(4000),
      })
      .prefault({}),
  })
  .strict();

export type Config = z.infer<typeof ConfigSchema>;
export type ConfigInput = z.input<typeof ConfigSchema>;

export function defaultConfig(): Config {
  return ConfigSchema.parse({});
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

/** Finds the nearest config file from `cwd` upward, stopping at the filesystem root. */
export function findConfigFile(cwd: string): string | null {
  let dir = resolve(cwd);
  for (;;) {
    for (const name of CONFIG_FILE_NAMES) {
      const candidate = join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export interface LoadedConfig {
  config: Config;
  path: string | null;
}

export function loadConfig(options: { cwd: string; path?: string; overrides?: DeepPartial<ConfigInput> }): LoadedConfig {
  const path = options.path ? resolve(options.cwd, options.path) : findConfigFile(options.cwd);
  let fileValue: unknown = {};
  if (path) {
    if (!existsSync(path)) throw new ConfigError(`Config file not found: ${path}`);
    try {
      fileValue = JSON.parse(readFileSync(path, "utf8"));
    } catch (error) {
      throw new ConfigError(`Config file ${path} is not valid JSON: ${(error as Error).message}`);
    }
  }
  const merged = deepMerge(fileValue, options.overrides ?? {});
  const parsed = ConfigSchema.safeParse(merged);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `  • ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n");
    throw new ConfigError(`Invalid configuration${path ? ` in ${path}` : ""}:\n${details}`);
  }
  return { config: parsed.data, path };
}

export type DeepPartial<T> = T extends (infer U)[] ? U[] : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function deepMerge(base: unknown, override: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(override)) return override === undefined ? base : override;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    out[key] = deepMerge(base[key], value);
  }
  return out;
}
