# Contributing to PR Story

Thanks for your interest in improving PR Story. Bug reports, ideas, documentation and code are all welcome.

## Ground rules

- Be kind and constructive; see the [Code of Conduct](CODE_OF_CONDUCT.md).
- Never include private or proprietary code, internal names, credentials or customer data in issues, examples, fixtures or tests. Examples must be original and generic.
- Report security problems privately, as described in [SECURITY.md](SECURITY.md).

## Getting started

```bash
git clone https://github.com/<your-fork>/pr-story.git
cd pr-story
npm install
npm run build
npm test
```

Node.js 20.10 or later is required. You do not need an AI API key or a GitHub token to work on the project: the tests and examples run offline on recorded data.

Run the CLI from source with `npm run dev -- <command>`, for example:

```bash
npm run dev -- render examples/webhook-retries/story.json --open
```

## Where things live

- `src/schemas/`: the story contract. Changing it affects every producer and consumer; see "Changing the contract" below.
- `src/generator/`: GitHub access, context building, AI stages, validation, assembly.
- `src/player/`: the browser application embedded in every story.
- `src/renderer/`, `src/cli/`: HTML output and the command line.
- `examples/`: recorded pull requests and AI responses used by tests and documentation.

[docs/architecture.md](docs/architecture.md) explains how the pieces fit together.

## Making a change

1. Open an issue first for anything larger than a small fix, so we can agree on the approach.
2. Create a branch, make the change, and add or update tests. Every behavior change should be covered.
3. Run `npm run typecheck && npm test`.
4. If you changed the player, open an example story in a browser (`npm run examples`, then open `examples/*/pr-story-*.html`) and check light and dark themes and a narrow window.
5. Open a pull request describing what changed and why.

### Changing the contract

- Additive, optional fields: bump the minor `STORY_SCHEMA_VERSION` and keep the player working with older documents.
- Anything else is a major version and needs discussion first.
- Run `npm run schema` to regenerate `src/schemas/story.schema.json`, update `docs/story-schema.md`, and run `npm run examples`.

### Changing prompts or stage schemas

Update the recorded responses in `examples/*/ai-responses.py`, regenerate them (`python3 examples/<name>/ai-responses.py`) and the examples (`npm run examples`), and explain in the pull request how the change improves stories. Before-and-after story excerpts from a real run help a lot.

## Style

- TypeScript in strict mode, ES modules, no default exports for internal modules.
- Keep the player free of runtime dependencies other than highlight.js, and keep every generated file self-contained and offline.
- All text from stories is untrusted: insert it with `textContent` or through `markdown.ts`.
- Prefer small, pure functions with tests over clever code.

## Releasing (maintainers)

1. Update the version in `package.json` and `src/version.ts`.
2. `npm run build && npm test`.
3. Tag the release and publish with `npm publish`.
