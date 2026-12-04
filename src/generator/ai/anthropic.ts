/**
 * Anthropic Claude provider. All Anthropic-specific behavior lives in this file:
 * client setup, structured output, prompt caching, refusal fallback, and error mapping.
 */
import Anthropic from "@anthropic-ai/sdk";
import { AIProviderError, parseJsonText, type AIProvider, type StructuredRequest, type StructuredResponse } from "./provider.js";

export interface AnthropicProviderOptions {
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  /** When omitted the SDK resolves credentials itself (ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile). */
  apiKey?: string;
  baseUrl?: string;
  maxRetries: number;
  timeoutMs: number;
  refusalFallback: boolean;
  /** Injected in tests. */
  client?: Anthropic;
}

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

type StreamParams = Parameters<Anthropic["messages"]["stream"]>[0];
type BetaStreamParams = Parameters<Anthropic["beta"]["messages"]["stream"]>[0];

export class AnthropicProvider implements AIProvider {
  readonly name = "anthropic";
  readonly model: string;
  private readonly client: Anthropic;

  constructor(private readonly options: AnthropicProviderOptions) {
    this.model = options.model;
    this.client =
      options.client ??
      new Anthropic({
        ...(options.apiKey ? { apiKey: options.apiKey } : {}),
        ...(options.baseUrl ? { baseURL: options.baseUrl } : {}),
        maxRetries: options.maxRetries, // the SDK retries 408/409/429/5xx and connection errors with backoff
        timeout: options.timeoutMs,
      });
  }

  async generate(request: StructuredRequest): Promise<StructuredResponse> {
    const params = {
      model: this.model,
      max_tokens: request.maxOutputTokens,
      system: request.system,
      messages: [
        {
          role: "user" as const,
          content: request.blocks.map((block) => ({
            type: "text" as const,
            text: block.text,
            ...(block.cache ? { cache_control: { type: "ephemeral" as const } } : {}),
          })),
        },
      ],
      output_config: {
        effort: this.options.effort,
        format: { type: "json_schema" as const, schema: request.schema },
      },
    };

    let message: Anthropic.Message | Anthropic.Beta.BetaMessage;
    try {
      // Streaming avoids HTTP timeouts on long generations; finalMessage() assembles the result.
      message = this.options.refusalFallback
        ? await this.client.beta.messages
            .stream({ ...params, betas: [FALLBACK_BETA], fallbacks: "default" } as unknown as BetaStreamParams)
            .finalMessage()
        : await this.client.messages.stream(params as unknown as StreamParams).finalMessage();
    } catch (error) {
      throw mapError(error);
    }

    const text = message.content
      .filter((block): block is Extract<typeof block, { type: "text" }> => block.type === "text")
      .map((block) => block.text)
      .join("");

    if (message.stop_reason === "refusal") {
      const details = (message as { stop_details?: { category?: string | null } }).stop_details;
      throw new AIProviderError(`The model declined the ${request.stage} request${details?.category ? ` (${details.category})` : ""}.`, "refusal", text);
    }
    if (message.stop_reason === "max_tokens") {
      throw new AIProviderError(
        `The ${request.stage} response hit the output limit (${request.maxOutputTokens} tokens). Increase ai.maxOutputTokens or reduce the pull request scope.`,
        "truncated",
        text,
      );
    }

    const usage = message.usage as Anthropic.Usage;
    return {
      json: parseJsonText(text),
      rawText: text,
      model: message.model,
      usage: {
        requests: 1,
        inputTokens: usage.input_tokens ?? 0,
        outputTokens: usage.output_tokens ?? 0,
        cacheReadTokens: usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
      },
    };
  }
}

function mapError(error: unknown): Error {
  if (error instanceof AIProviderError) return error;
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new AIProviderError("Anthropic rejected the credentials. Run `ant auth login` or set the API key environment variable named in ai.apiKeyEnv.", "auth");
  }
  if (error instanceof Anthropic.RateLimitError) return new AIProviderError("Anthropic rate limit reached after retries. Try again later.", "rate-limit");
  if (error instanceof Anthropic.BadRequestError) return new AIProviderError(`Anthropic rejected the request: ${error.message}`, "bad-request");
  if (error instanceof Anthropic.APIConnectionError) return new AIProviderError(`Could not reach the Anthropic API: ${error.message}`, "network");
  if (error instanceof Anthropic.APIError) return new AIProviderError(`Anthropic API error ${error.status ?? ""}: ${error.message}`, "other");
  return error instanceof Error ? error : new Error(String(error));
}
