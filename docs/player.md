# The player

The player is the presentation half of PR Story: a small browser application that renders any valid story document. The same bundle is embedded in every generated file.

## Structure

```text
src/player/
  main.ts              reads <script id="pr-story-data">, checks the version, starts the app
  app.ts               PlayerApp: layout, routing, progress, keyboard, theme
  model.ts             indexes over the story (chapters in reading order, sections by file, …)
  state.ts             progress persisted in localStorage (when available)
  markdown.ts          safe Markdown subset → escaped HTML
  dom.ts               h() element helper, icons, clipboard
  navigation/
    router.ts          hash routes ⇄ Route objects
    steps.ts           the guided path and progress
    keyboard.ts        key → action mapping
  code-viewer/
    rows.ts            file snapshot → display rows (base/head numbers, diff, gaps)
    split-lines.ts     highlighter HTML → one balanced fragment per line
    highlight.ts       highlight.js core + bundled languages
    viewer.ts          rows → table with markers, ranges and focus
  components/          sidebar, overview, chapter, file view, review, explanation panel, help
  styles/player.css    one stylesheet; light and dark themes
```

## Routes

| Hash | View |
|---|---|
| `#/overview` | Problem, solution, prerequisites, key concepts, reading path, PR description |
| `#/chapter/<chapterId>[/<sectionId>]` | A chapter, with the given section active |
| `#/file/<fileId>[/L<line>]` | A whole file with diff markers, explained ranges and a target line |
| `#/review` | Review checks by priority, risks, testing, uncertainties |

Hash routes work on `file://` URLs, support the back button, and make every view linkable. Unknown ids fall back to the overview.

## Guided and free navigation

The guided path is: overview → every code section in reading order → review checklist. Next and Previous follow it. Opening a file view or jumping to any chapter does not lose your place: Next continues from the last guided step you visited. Progress counts visited steps and checked review items, and is stored per pull request head commit.

## Code presentation

`buildFileRows` reconstructs a unified view from the snapshot: context lines with both line numbers, added lines, removed lines (with their base numbers) placed where they were, and gaps for lines that are not embedded. Highlighting runs once per file on whole segments, so multi-line constructs (block comments, template strings) are colored correctly, and `splitHighlightedHtml` splits the result into balanced per-line fragments.

In a chapter, each section shows its range plus three lines of context, expandable 15 lines at a time; the explained range has an accent bar, focus lines are highlighted, and context is dimmed. Line numbers link to the file view. Each section has Copy, Source (GitHub permalink to the lines) and Diff (the lines in the pull request diff).

## Keyboard

| Keys | Action |
|---|---|
| `→` `j` `n` / `←` `k` `p` | Next / previous step |
| `]` / `[` | Next / previous chapter |
| `1`–`9` | Jump to chapter |
| `o` / `r` | Overview / review checklist |
| `c` | Copy the active section |
| `/` | Filter files |
| `e` | Toggle the explanation panel |
| `t` | Toggle light / dark |
| `?` | Shortcut help |
| `Esc` | Close dialogs and menus |

## Responsive layout

- Wide screens: sidebar, content and explanation panel.
- Below 1120 px: the panel is hidden and the active section's explanation appears inside its card.
- Below 780 px: the sidebar becomes a drawer behind a menu button.
- Print: content only, with every explanation inline.

## Security

All story text is untrusted. It is inserted with `textContent` or through `markdown.ts`, which escapes everything before applying formatting and only allows `http(s)` and in-document links. Highlighter output is HTML generated from escaped source. The document's CSP allows only the hashed inline script and style, so even a missed escape could not execute or load anything.

## Building

`npm run build:player` bundles `main.ts` (IIFE, ES2020 target) and `player.css` with esbuild into `dist/player/`. The renderer inlines both. Supported browsers: current Chrome, Edge, Firefox and Safari (15+).
