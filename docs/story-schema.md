# Story schema

The story document is the contract between the generator and the player. It is defined with zod in [`src/schemas/story.ts`](../src/schemas/story.ts) and published as JSON Schema (draft 2020-12) in [`src/schemas/story.schema.json`](../src/schemas/story.schema.json). Print it with `pr-story schema`; validate a file with `pr-story validate story.json`.

The schema is independent of the AI provider and of the presentation: nothing in it names a model, a vendor, or a UI element.

## Versioning

`schemaVersion` follows semantic versioning. The player accepts any `1.x` document. Additive, optional changes bump the minor version; anything that could break an existing reader bumps the major version.

## Shape

```text
StoryDocument
├── schemaVersion            "1.0.0"
├── generator                name, version, generatedAt, ai { provider, model, usage } | null
├── pullRequest              host, owner, repo, number, title, url, author, state, isDraft,
│                            baseRef, headRef, baseSha, headSha, createdAt, updatedAt,
│                            description, labels, stats, commits[]
├── overview                 headline, problem, solution, prerequisites, keyConcepts[], readingGuide
├── files[]                  FileSnapshot
├── chapters[]               Chapter (with sections[])
├── readingOrder[]           chapter ids
├── relationships[]          fromFileId, toFileId, kind, description
├── reviewIntentions[]       id, question, why, priority, category, chapterIds[], evidence[]
├── risks[]                  id, title, description, severity, confidence, mitigation, evidence[]
├── testing                  summary, behaviors[] { behavior, status, evidence[] }, gaps[]
├── uncertainties[]          statement, kind, reason
└── quality                  checks[] { name, status, detail }
```

Text fields marked as Markdown support a safe subset (paragraphs, lists, quotes, headings, fenced code, inline code, bold, italic, http(s) links). Raw HTML is always shown as text.

## Files and line numbers

```text
FileSnapshot
├── id, path, previousPath, status        added | modified | removed | renamed | context
├── language                              highlight.js id (typescript, python, …) or plaintext
├── role                                  this file's responsibility in the change
├── isTest, stats { additions, deletions }
├── lineSide                              head | base
├── content { totalLines, segments[] }    segments: { start, lines[] }
├── diff { added[], removed[] } | null    null for context files
└── links { source, diff }
```

- Every line number in the document (sections, focus, evidence) refers to the file's **`lineSide`**: head-version numbers for most files, base-version numbers for removed files.
- `content.segments` hold the embedded source. Small files are embedded whole (one segment from line 1). Very large files embed only windows around what the story references and around the changes; the player shows the gaps.
- `diff.added` lists ranges of head lines added or changed by the pull request.
- `diff.removed` lists blocks of removed base lines: `afterLine` is the head line they followed (0 = before the first line), `baseStart` their first base line number. With this the player reconstructs a unified view with both base and head line numbers.
- `status: "context"` marks unchanged files included because the story refers to them.

## Chapters and sections

```text
Chapter
├── id, title, goal, whyHere, narrative
├── connections { fromPrevious, toNext }
└── sections[]
    CodeSection
    ├── id, title, fileId, startLine, endLine
    ├── focus[] { start, end }            inside [startLine, endLine]
    ├── explanation { why, how, decisions[], interactions, assumptions[] }
    ├── confidence                        verified | inferred | uncertain
    └── links { source, diff }
```

`readingOrder` lists every chapter id exactly once in the recommended order.

## Evidence

Review intentions, risks and test behaviors point at code with `CodeRef`:

```json
{ "fileId": "src-queue-worker-ts", "startLine": 31, "endLine": 35, "note": "Release on shutdown", "links": { "source": "…#L31-L35", "diff": "…R31-R35" } }
```

## Integrity rules

Beyond the JSON Schema, `validateStoryDocument` enforces:

- ids are unique within files, chapters, sections, review intentions and risks;
- every `fileId` exists and every referenced range is within the file and embedded;
- focus ranges sit inside their section;
- each chapter has a narrative or at least one section, and every section has a `why`;
- `readingOrder` is a permutation of the chapter ids;
- review intentions only link to existing chapters;
- segments are ordered and non-overlapping; context files have no diff.

## Minimal example

```json
{
  "schemaVersion": "1.0.0",
  "generator": { "name": "my-tool", "version": "1.0.0", "generatedAt": "2026-01-01T00:00:00Z", "ai": null },
  "pullRequest": {
    "host": "github.com", "owner": "o", "repo": "r", "number": 1, "title": "Add greeting",
    "url": "https://github.com/o/r/pull/1", "author": { "login": "dev", "url": null },
    "state": "open", "isDraft": false, "baseRef": "main", "headRef": "greet",
    "baseSha": "aaa", "headSha": "bbb", "createdAt": "2026-01-01T00:00:00Z", "updatedAt": null,
    "description": "", "labels": [], "stats": { "commits": 1, "additions": 2, "deletions": 0, "changedFiles": 1 }, "commits": []
  },
  "overview": { "headline": "Adds a greeting.", "problem": "", "solution": "", "prerequisites": "", "keyConcepts": [], "readingGuide": "" },
  "files": [{
    "id": "greet-py", "path": "greet.py", "previousPath": null, "status": "added", "language": "python",
    "role": "New greeting helper.", "isTest": false, "stats": { "additions": 2, "deletions": 0 }, "lineSide": "head",
    "content": { "totalLines": 2, "segments": [{ "start": 1, "lines": ["def greet(name):", "    return f\"Hello, {name}\""] }] },
    "diff": { "added": [{ "start": 1, "end": 2 }], "removed": [] },
    "links": { "source": null, "diff": null }
  }],
  "chapters": [{
    "id": "greeting", "title": "The greeting", "goal": "", "whyHere": "", "narrative": "",
    "connections": { "fromPrevious": "", "toNext": "" },
    "sections": [{
      "id": "greet", "title": "greet()", "fileId": "greet-py", "startLine": 1, "endLine": 2, "focus": [],
      "explanation": { "why": "Centralizes the greeting format.", "how": "", "decisions": [], "interactions": "", "assumptions": [] },
      "confidence": "verified", "links": { "source": null, "diff": null }
    }]
  }],
  "readingOrder": ["greeting"],
  "relationships": [], "reviewIntentions": [], "risks": [],
  "testing": { "summary": "", "behaviors": [], "gaps": [] },
  "uncertainties": [], "quality": { "checks": [] }
}
```

Save it as `story.json` and run `pr-story render story.json --open`: any tool that produces this document gets the full player for free.
