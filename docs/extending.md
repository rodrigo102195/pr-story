# Extending PR Story

## Add an AI provider

A provider turns a structured request into JSON. It does not know about stages, prompts, or the player.

```ts
import { registerProvider, type AIProvider, type StructuredRequest } from "pr-story";

class MyProvider implements AIProvider {
  readonly name = "my-provider";
  constructor(readonly model: string) {}

  async generate(request: StructuredRequest) {
    // request.system      system prompt
    // request.blocks      ordered text blocks; `cache: true` marks the stable prefix
    // request.schema      JSON Schema the output must match (strict subset: no numeric/string limits)
    // request.maxOutputTokens
    const text = await callYourModel(request);
    return {
      json: JSON.parse(text),
      rawText: text,
      model: this.model,
      usage: { requests: 1, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    };
  }
}

registerProvider("my-provider", ({ config, env }) => new MyProvider(config.ai.model));
```

Then set `"ai": { "provider": "my-provider", "model": "…" }`. The pipeline validates every response against the stage schema and retries with feedback, so a provider only has to return parseable JSON. Throw `AIProviderError` with a `kind` (`auth`, `rate-limit`, `refusal`, `truncated`, `network`, …) for clear CLI messages.

The registry is in-process: use it from your own entry point that calls `generateStory` (below), or contribute the provider to `src/generator/ai/`.

## Add a code host

Implement `PullRequestSource`:

```ts
interface PullRequestSource {
  load(): Promise<PullRequestData>;                                         // metadata, files with unified diff hunks, tree
  readFile(path: string, side: "head" | "base"): Promise<string | null>;    // null for missing or binary files
}
```

`PullRequestData.info` uses the contract's `PullRequestInfo`; `files[].patch` is a unified diff without file headers (GitHub's format). `FixturePullRequestSource` is a compact reference implementation.

## Use the library

```ts
import { consoleLogger, defaultConfig, generateStory, GitHubClient, GitHubPullRequestSource, AnthropicProvider, renderStoryHtml } from "pr-story";

const config = defaultConfig();
const ref = { host: "github.com", owner: "o", repo: "r", number: 42 };
const source = new GitHubPullRequestSource(new GitHubClient({ apiUrl: config.github.apiUrl, token: process.env.GITHUB_TOKEN ?? null }), ref, config.analysis.maxFileBytes);
const provider = new AnthropicProvider({ model: config.ai.model, effort: "high", maxRetries: 3, timeoutMs: 900_000, refusalFallback: true });

const { story, usage } = await generateStory({ source, provider, config, logger: consoleLogger({ verbose: false }) });
const html = renderStoryHtml(story);
```

## Build another presentation

The story JSON is the stable interface. A VS Code extension, a GitHub App comment summarizer or a slide generator can read it directly: validate with `validateStoryDocument`, then use `chapters` in `readingOrder`, resolve `fileId`s through `files`, and read code from `content.segments`.

## Change the methodology

Prompts are in `src/generator/story/prompts/index.ts`, stage schemas in `stage-schemas.ts`, orchestration in `pipeline.ts`. When you change a stage schema, update the recorded responses in `examples/*/ai-responses.py`, run `python3 examples/<name>/ai-responses.py` and `npm run examples`, and keep `npm test` green.

## Record a new example

1. Create `examples/<name>/repo/base/…` and `repo/head/…` with the files before and after the change, and `meta.json` with pull request metadata (see the existing examples).
2. Write the recorded AI responses in `examples/<name>/ai/` (or generate them by hand-editing a real run's output).
3. Run `npm run examples`. It builds `github.json` with real diffs (`git diff --no-index`), runs the full pipeline offline, and writes `story.json` and the HTML.

Examples must be original and generic: no private code, internal names or confidential details.
