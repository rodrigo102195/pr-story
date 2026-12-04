# Security policy

## Reporting a vulnerability

Please do **not** open a public issue for security problems. Use GitHub's **Report a vulnerability** button on the repository's Security tab (private vulnerability reporting). Include a description, steps to reproduce, and the impact you expect. We aim to acknowledge reports within a few days and will coordinate a fix and disclosure with you.

## Supported versions

Security fixes are made on the latest released version.

## What we consider in scope

- **Generated HTML**: script injection through story content (titles, narrative, code, file paths), escape from the embedded data block, bypasses of the Content-Security-Policy, or any network request made by a generated file.
- **Secrets**: API keys or tokens appearing in logs, story JSON, HTML, or error messages.
- **Prompt injection with side effects**: pull request content that makes PR Story read files outside the repository, write outside the output directory, or run commands.
- **Supply chain**: dependencies bundled into the player.

## Design notes

- Generated files embed a CSP (`default-src 'none'` with hashed inline script and style), so they cannot load or send anything.
- All story text is treated as untrusted and rendered as text or through an escaping Markdown renderer that only allows `http(s)` and in-document links.
- Credentials are read from environment variables (or the GitHub CLI) at runtime and are never written to configuration, output files or logs; log output passes through a redaction filter.
- Generating a story sends pull request content to the configured AI provider. Only use PR Story with providers and accounts approved for that code.
