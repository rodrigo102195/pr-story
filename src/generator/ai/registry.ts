import type { Config } from "../../config/config.js";
import { AnthropicProvider } from "./anthropic.js";
import { FixtureProvider } from "./fixture.js";
import type { AIProvider } from "./provider.js";

export interface ProviderFactoryOptions {
  config: Config;
  env: NodeJS.ProcessEnv;
  /** Directory of recorded responses for the fixture provider. */
  fixtureDir?: string;
}

export type ProviderFactory = (options: ProviderFactoryOptions) => AIProvider;

const factories = new Map<string, ProviderFactory>([
  [
    "anthropic",
    ({ config, env }) =>
      new AnthropicProvider({
        model: config.ai.model,
        effort: config.ai.effort,
        apiKey: env[config.ai.apiKeyEnv]?.trim() || undefined,
        baseUrl: config.ai.baseUrl,
        maxRetries: config.ai.maxRetries,
        timeoutMs: config.ai.timeoutMs,
        refusalFallback: config.ai.refusalFallback,
      }),
  ],
  [
    "fixture",
    ({ fixtureDir }) => {
      if (!fixtureDir) throw new Error("The fixture provider needs a directory of recorded responses (--ai-fixture <dir>).");
      return new FixtureProvider(fixtureDir);
    },
  ],
]);

/** Registers an additional provider. See docs/extending.md. */
export function registerProvider(name: string, factory: ProviderFactory): void {
  factories.set(name, factory);
}

export function availableProviders(): string[] {
  return [...factories.keys()];
}

export function createProvider(name: string, options: ProviderFactoryOptions): AIProvider {
  const factory = factories.get(name);
  if (!factory) throw new Error(`Unknown AI provider "${name}". Available: ${availableProviders().join(", ")}.`);
  return factory(options);
}
