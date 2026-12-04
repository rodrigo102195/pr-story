import { describe, expect, it } from "vitest";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { AnthropicProvider } from "../../src/generator/ai/anthropic.js";
import { toStructuredOutputSchema } from "../../src/generator/ai/json-schema.js";
import { AIProviderError, parseJsonText } from "../../src/generator/ai/provider.js";
import { createProvider, registerProvider, availableProviders } from "../../src/generator/ai/registry.js";
import { defaultConfig } from "../../src/config/config.js";

function fakeClient(message: Record<string, unknown>) {
  const calls: { endpoint: string; params: Record<string, unknown> }[] = [];
  const stream = (endpoint: string) => (params: Record<string, unknown>) => {
    calls.push({ endpoint, params });
    return { finalMessage: async () => message };
  };
  const client = { messages: { stream: stream("messages") }, beta: { messages: { stream: stream("beta") } } } as unknown as Anthropic;
  return { client, calls };
}

const okMessage = {
  content: [{ type: "thinking", thinking: "" }, { type: "text", text: '{"answer": 42}' }],
  stop_reason: "end_turn",
  model: "claude-test",
  usage: { input_tokens: 1200, output_tokens: 300, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 },
};

const request = {
  stage: "analyze",
  system: "system prompt",
  blocks: [{ text: "big context", cache: true }, { text: "instruction" }],
  schema: { type: "object", properties: { answer: { type: "number" } }, required: ["answer"], additionalProperties: false },
  schemaName: "analyze",
  maxOutputTokens: 64000,
};

function provider(client: Anthropic, refusalFallback = true) {
  return new AnthropicProvider({ model: "claude-test", effort: "high", maxRetries: 0, timeoutMs: 60_000, refusalFallback, client });
}

describe("AnthropicProvider", () => {
  it("sends structured output, effort and cache hints, and maps usage", async () => {
    const { client, calls } = fakeClient(okMessage);
    const result = await provider(client).generate(request);
    expect(result.json).toEqual({ answer: 42 });
    expect(result.usage).toEqual({ requests: 1, inputTokens: 1200, outputTokens: 300, cacheReadTokens: 1000, cacheWriteTokens: 0 });

    const { endpoint, params } = calls[0]!;
    expect(endpoint).toBe("beta");
    expect(params).toMatchObject({
      model: "claude-test",
      max_tokens: 64000,
      system: "system prompt",
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high", format: { type: "json_schema", schema: request.schema } },
    });
    const content = (params.messages as { content: Record<string, unknown>[] }[])[0]!.content;
    expect(content[0]).toEqual({ type: "text", text: "big context", cache_control: { type: "ephemeral" } });
    expect(content[1]).toEqual({ type: "text", text: "instruction" });
  });

  it("uses the standard endpoint when refusal fallback is off", async () => {
    const { client, calls } = fakeClient(okMessage);
    await provider(client, false).generate(request);
    expect(calls[0]!.endpoint).toBe("messages");
    expect(calls[0]!.params).not.toHaveProperty("fallbacks");
  });

  it("turns refusals and truncation into typed errors", async () => {
    const refused = provider(fakeClient({ ...okMessage, stop_reason: "refusal", stop_details: { category: "cyber" } }).client);
    await expect(refused.generate(request)).rejects.toMatchObject({ kind: "refusal", message: expect.stringContaining("cyber") });
    const truncated = provider(fakeClient({ ...okMessage, stop_reason: "max_tokens" }).client);
    await expect(truncated.generate(request)).rejects.toMatchObject({ kind: "truncated" });
  });
});

describe("provider plumbing", () => {
  it("parses JSON that arrives fenced or with prose", () => {
    expect(parseJsonText('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJsonText('Here you go: {"a":1} done')).toEqual({ a: 1 });
    expect(() => parseJsonText("no json")).toThrow(AIProviderError);
  });

  it("converts zod schemas to strict structured-output schemas", () => {
    const schema = toStructuredOutputSchema(z.object({ name: z.string().min(3), items: z.array(z.object({ n: z.number().int().max(5) })).min(1) }));
    expect(schema).toEqual({
      type: "object",
      properties: {
        name: { type: "string" },
        items: { type: "array", items: { type: "object", properties: { n: { type: "integer" } }, required: ["n"], additionalProperties: false } },
      },
      required: ["name", "items"],
      additionalProperties: false,
    });
  });

  it("lets new providers register without touching the pipeline", () => {
    registerProvider("echo", () => ({ name: "echo", model: "echo-1", generate: async () => ({ json: {}, rawText: "{}", model: "echo-1", usage: { requests: 1, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } }) }));
    expect(availableProviders()).toContain("echo");
    expect(createProvider("echo", { config: defaultConfig(), env: {} }).model).toBe("echo-1");
    expect(() => createProvider("nope", { config: defaultConfig(), env: {} })).toThrow(/Unknown AI provider/);
  });

  it("never needs an API key in configuration", () => {
    const anthropic = createProvider("anthropic", { config: defaultConfig(), env: { ANTHROPIC_API_KEY: "sk-ant-test-key" } });
    expect(anthropic.name).toBe("anthropic");
    expect(JSON.stringify(defaultConfig())).not.toMatch(/sk-ant/);
  });
});
