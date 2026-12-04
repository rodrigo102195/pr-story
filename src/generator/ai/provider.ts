/**
 * The provider boundary. The story methodology only talks to this interface; nothing outside
 * src/generator/ai/ knows which vendor, SDK or model is in use.
 */

export interface PromptBlock {
  text: string;
  /** Hint that this block is a stable prefix worth caching across requests (providers may ignore it). */
  cache?: boolean;
}

export interface StructuredRequest {
  /** Methodology stage, e.g. "analyze". Used for logging, usage reporting and fixtures. */
  stage: string;
  system: string;
  blocks: PromptBlock[];
  /** JSON Schema (draft 2020-12 subset) the output must satisfy. */
  schema: Record<string, unknown>;
  schemaName: string;
  maxOutputTokens: number;
}

export interface TokenUsage {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface StructuredResponse {
  /** Parsed JSON (not yet validated against the stage schema). */
  json: unknown;
  rawText: string;
  usage: TokenUsage;
  model: string;
}

export interface AIProvider {
  readonly name: string;
  readonly model: string;
  generate(request: StructuredRequest): Promise<StructuredResponse>;
}

export type AIErrorKind = "auth" | "rate-limit" | "refusal" | "truncated" | "invalid-output" | "network" | "bad-request" | "other";

export class AIProviderError extends Error {
  override name = "AIProviderError";
  constructor(
    message: string,
    readonly kind: AIErrorKind,
    readonly rawText?: string,
  ) {
    super(message);
  }
}

export function emptyUsage(): TokenUsage {
  return { requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
}

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    requests: a.requests + b.requests,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  };
}

/** Extracts a JSON object from model text, tolerating code fences or leading prose. */
export function parseJsonText(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(trimmed);
    if (fenced) return JSON.parse(fenced[1]!);
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new AIProviderError("The model response was not JSON.", "invalid-output", text);
  }
}
