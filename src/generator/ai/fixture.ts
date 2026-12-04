import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AIProviderError, emptyUsage, type AIProvider, type StructuredRequest, type StructuredResponse } from "./provider.js";

/**
 * Replays recorded responses: `<directory>/<stage>.json`. Used by tests, by the bundled
 * examples, and for iterating on the player without spending tokens.
 */
export class FixtureProvider implements AIProvider {
  readonly name = "fixture";
  readonly requests: StructuredRequest[] = [];

  constructor(
    private readonly directory: string,
    readonly model = "recorded",
  ) {}

  async generate(request: StructuredRequest): Promise<StructuredResponse> {
    this.requests.push(request);
    const file = join(this.directory, `${request.stage}.json`);
    if (!existsSync(file)) throw new AIProviderError(`No recorded response for stage "${request.stage}" (${file}).`, "other");
    const rawText = readFileSync(file, "utf8");
    return { json: JSON.parse(rawText), rawText, model: this.model, usage: { ...emptyUsage(), requests: 1 } };
  }
}

/** An in-memory provider for tests: responses keyed by stage, or a function. */
export class ScriptedProvider implements AIProvider {
  readonly name = "scripted";
  readonly model = "scripted";
  readonly requests: StructuredRequest[] = [];

  constructor(private readonly responses: Record<string, unknown[] | ((request: StructuredRequest) => unknown)>) {}

  async generate(request: StructuredRequest): Promise<StructuredResponse> {
    this.requests.push(request);
    const entry = this.responses[request.stage];
    let value: unknown;
    if (typeof entry === "function") value = entry(request);
    else if (Array.isArray(entry) && entry.length > 0) value = entry.length > 1 ? entry.shift() : entry[0];
    else throw new AIProviderError(`No scripted response for stage "${request.stage}".`, "other");
    if (value instanceof Error) throw value;
    const rawText = JSON.stringify(value);
    return { json: value, rawText, model: this.model, usage: { requests: 1, inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 } };
  }
}
