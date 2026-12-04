# Examples

Each example is a fictional, original pull request recorded in full so the real pipeline can run offline:

| Path | Purpose |
|---|---|
| `meta.json` | Pull request metadata and commits |
| `repo/base/`, `repo/head/` | Files before and after the change |
| `github.json` | Recorded GitHub data built from the above (`node scripts/build-fixture.mjs <dir>`) |
| `ai-responses.py` → `ai/*.json` | Recorded responses for each AI stage (explore, analyze, compose, verify) |
| `story.json` | The generated story document |
| `pr-story-<n>.html` | The standalone review; download and open it in a browser |

Regenerate everything with `npm run examples`.

- **webhook-retries** (TypeScript): retries with exponential backoff, Retry-After, richer dead letters, and clean shutdown. Shows context expansion (one requested file read, two unavailable and declared as limits) and a fact-check correction.
- **notes-dry-run** (Python): a `--dry-run` flag built by splitting planning from execution. Shows an unchanged context file used as evidence and an uncertain explanation.
