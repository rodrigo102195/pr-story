# Architecture

PR Story is two programs that never import each other's code, connected by one data contract.

```mermaid
flowchart TB
  subgraph gen["Generator · src/generator"]
    direction TB
    src["PullRequestSource<br/>github/source.ts"]
    ctx["Context builder<br/>context/builder.ts"]
    pipe["Pipeline<br/>story/pipeline.ts"]
    prov["AIProvider<br/>ai/provider.ts"]
    val["Validation<br/>validation/*"]
    asm["Assembler<br/>story/assemble.ts"]
    src --> ctx --> pipe
    pipe <--> prov
    pipe --> val --> asm
  end
  contract[["Story contract · src/schemas<br/>StoryDocument (zod) · story.schema.json · validate.ts"]]
  subgraph play["Player · src/player"]
    direction TB
    main["main.ts reads #pr-story-data"]
    app["PlayerApp: routing, progress, keyboard"]
    comp["components/*"]
    cv["code-viewer/*"]
    main --> app --> comp --> cv
  end
  asm --> contract
  contract --> render["Renderer · src/renderer/render.ts"]
  play -- "bundled once by esbuild" --> render
  render --> html["standalone HTML"]
```

## Boundaries

| Boundary | Rule | Enforced by |
|---|---|---|
| AI → story | The AI returns content only, as JSON matching a stage schema. It references code by path and line; it never supplies code, HTML, CSS or JavaScript. | Stage schemas (`story/stage-schemas.ts`), structured output, zod validation, assembler |
| Generator → player | The only thing that crosses is a `StoryDocument`. | `validateStoryDocument()` before rendering; the player imports types only |
| Provider → pipeline | The pipeline talks to `AIProvider`; vendor code lives in one file per provider. | `ai/provider.ts`, `ai/registry.ts` |
| Code host → pipeline | The pipeline talks to `PullRequestSource`. | `github/types.ts` |
| Story → browser | All story text is untrusted: rendered as text or through an escaping Markdown renderer. | `player/dom.ts`, `player/markdown.ts`, CSP |

## Generator

**Sources** (`github/`). `GitHubPullRequestSource` loads the pull request, its commits and files (paginated), and the head tree, and reads files at the head or base commit through the raw contents API (binary and oversized files are skipped). `FixturePullRequestSource` replays the same data from a JSON file for tests and examples. `parsePatch` turns unified diff hunks into the contract's diff representation: added line ranges in head numbering, and removed blocks anchored to the head line they follow.

**Context** (`context/`). The context is everything the AI may know: PR metadata and commits, an annotated listing of every analyzed changed file (head line numbers, `+` for added lines, unnumbered `-` lines where code was removed), related unchanged files (local imports of changed files and mirrored tests, plus files the AI asks for), a repository map ranked by proximity to the change, and a list of context limits. `fitToBudget` keeps it under `analysis.maxContextTokens` by dropping related files first and then showing only windows around changes in the largest files, recording each omission so reviewers can see it.

**Pipeline** (`story/pipeline.ts`). Runs the methodology stages (see [methodology.md](methodology.md)). The rendered context is frozen after the explore stage, so every later request starts with byte-identical text the provider can cache. Each stage output is validated against its zod schema; on failure the model gets one retry with the validation errors as feedback.

**Validation** (`validation/`). `findReferenceIssues` checks every path and line range in the draft against the snapshot and phrases problems so the model can fix them in a repair stage. `sanitizeDraft` then makes any remaining problems safe deterministically (clamps ranges, drops references to unknown files, normalizes ids) and reports what it changed. `findUngroundedIdentifiers` checks identifiers quoted in prose against the analyzed code.

**Assembly** (`story/assemble.ts`). Combines the draft with the snapshot: file snapshots with the real source (whole files, or windows for very large ones), diffs, roles, permalinks to source lines (`/blob/<sha>/path#L10-L20`) and to diff lines (`/pull/N/files#diff-<sha256(path)>R10-R20`), context files that the story refers to, quality checks, uncertainties (including context limits), and token usage. The result is validated again; an invalid document at this point is a bug.

## Contract

`src/schemas/story.ts` defines `StoryDocument` with zod, which gives runtime validation, TypeScript types, and the published JSON Schema (`npm run schema`, checked by a test). `validate.ts` adds the integrity checks a schema cannot express: unique ids, every reference pointing at an existing file and at embedded lines, focus ranges inside their section, and a reading order that is a permutation of the chapters. See [story-schema.md](story-schema.md).

## Renderer

`renderStoryHtml` fills `templates/player.html` with:

- the player script and stylesheet from `dist/player/` (built by `npm run build:player`);
- the story as `<script type="application/json">`, serialized so that `<`, `>`, `&`, U+2028 and U+2029 are escaped and the data cannot terminate its element;
- a Content-Security-Policy: `default-src 'none'`, `script-src` and `style-src` pinned to SHA-256 hashes of the inline code, `img-src data:`, `base-uri 'none'`, `form-action 'none'`. The page cannot load or send anything.

## Player

See [player.md](player.md). In short: a vanilla TypeScript application (no framework) of about 230 KB minified including highlight.js with 40+ languages. It reads the embedded JSON, builds indexes, and renders three regions driven by hash routes.

### Why vanilla TypeScript and not React

The player is a document viewer with a handful of views and no complex shared state. A framework would add runtime weight to every generated file and a build-time dependency surface, without making the views simpler. Small DOM helpers (`h()`, an escaping Markdown renderer) and full re-renders of a region on navigation are enough, keep the bundle small, and keep the security story simple: all text goes through `textContent` or an escaping renderer.

## Key decisions and trade-offs

| Decision | Alternatives considered | Why |
|---|---|---|
| AI references code by line; the generator attaches code | Let the AI quote code | Quoted code can be wrong; the snapshot cannot. It also cuts output tokens. |
| One annotated listing per file (head numbers, `+`, `-`) | Separate full file and diff | One numbering system for the model to cite, fewer tokens, removed lines still visible. |
| Several focused AI stages | One "write the story" prompt | Each stage has a narrow job and its own schema; analysis is done before writing, and fact-checking is a separate, adversarial pass. Shared context is cached, so extra stages are cheap. |
| Deterministic repair after AI repair | Fail on bad references | A story with one clamped reference is more useful than no story; every adjustment is reported in the quality checks. |
| Hash routing | History API | Works on `file://` URLs and gives every view a deep link. |
| CSP with hashes | `unsafe-inline` | Guarantees offline behavior and blocks injected scripts even if escaping failed somewhere. |
| zod as the schema source | Hand-written JSON Schema | One definition for runtime validation, types and the published schema. |
