# Configuration

PR Story reads the nearest `pr-story.config.json` or `.pr-story.json`, searching from the current directory upward. Command-line flags override the file and the file overrides the defaults. Unknown keys are rejected with a message naming them. Create a starter file with `pr-story init`.

Secrets never go in this file: `ai.apiKeyEnv` and `github.tokenEnv` name environment variables.

## `ai`

| Key | Default | Description |
|---|---|---|
| `provider` | `"anthropic"` | Registered provider id. |
| `model` | `"claude-opus-5-5"` | Model id passed to the provider. Flag: `--model`. |
| `effort` | `"high"` | Reasoning effort: `low`, `medium`, `high`, `xhigh`, `max`. Flag: `--effort`. |
| `maxOutputTokens` | `64000` | Output limit per request. Large pull requests may need more for the compose stage. |
| `apiKeyEnv` | `"ANTHROPIC_API_KEY"` | Environment variable holding an API key. When unset, the Anthropic SDK uses `ANTHROPIC_AUTH_TOKEN` or an `ant auth login` profile. |
| `baseUrl` | (unset) | Alternative API endpoint, for example a gateway. |
| `maxRetries` | `3` | Transport retries for rate limits, overload and network errors (with backoff). |
| `maxOutputRetries` | `1` | Retries when a stage's output fails schema validation; the errors are sent back to the model. |
| `refusalFallback` | `true` | Anthropic only: let the API retry a declined request on its recommended fallback model. Turn off for models that do not support server-side fallback. |
| `timeoutMs` | `900000` | Request timeout. |

## `github`

| Key | Default | Description |
|---|---|---|
| `apiUrl` | `"https://api.github.com"` | REST API root. For GitHub Enterprise Server hosts other than github.com, `https://<host>/api/v3` is used unless you set this. |
| `tokenEnv` | `["GITHUB_TOKEN", "GH_TOKEN"]` | Environment variables checked, in order, for a token. |
| `useGhCli` | `true` | Fall back to `gh auth token`. |

## `analysis`

| Key | Default | Description |
|---|---|---|
| `includeTests` | `true` | Analyze changed test files and look for mirrored tests of changed sources. |
| `includeRelatedFiles` | `true` | Add local imports of changed files and mirrored tests to the context. |
| `contextExpansion` | `true` | Run the explore stage, in which the AI requests more repository files. Flag: `--no-expand`. |
| `maxRequestedFiles` | `12` | Files the AI may request in the explore stage. |
| `maxRelatedFiles` | `20` | Related files added by import analysis. |
| `maxContextTokens` | `300000` | Estimated token budget for the shared context (about 3.5 characters per token). Keep it below the model's context window. |
| `maxFileBytes` | `250000` | Files larger than this are not read. |
| `verify` | `true` | Run the fact-check stage. Flag: `--no-verify`. |
| `maxRepairAttempts` | `1` | AI repair rounds for invalid references before deterministic sanitization. |
| `exclude` | lockfiles, `dist/`, `vendor/`, `node_modules/`, minified files, source maps, snapshots | Glob patterns (`**`, `*`, `?`) for changed files that are listed but not analyzed. |
| `instructions` | `""` | Extra guidance for the narrator, appended to the compose stage. Flag: `--instructions`. |

## `output`

| Key | Default | Description |
|---|---|---|
| `directory` | `"./pr-story-output"` | Where files are written. Flag: `--out`. |
| `fileName` | `"pr-story-{number}.html"` | Supports `{owner}`, `{repo}`, `{number}`. |
| `writeJson` | `true` | Also write the story JSON next to the HTML. |
| `open` | `false` | Open the HTML when done. Flag: `--open`. |
| `maxEmbeddedFileLines` | `4000` | Files longer than this embed only the windows the story needs. |

## Example

```json
{
  "ai": { "model": "claude-opus-5-5", "effort": "high" },
  "analysis": {
    "exclude": ["**/package-lock.json", "**/generated/**"],
    "instructions": "Check that every new HTTP handler validates its input and has a test."
  },
  "output": { "directory": "./reviews", "fileName": "{repo}-{number}.html", "open": true }
}
```
