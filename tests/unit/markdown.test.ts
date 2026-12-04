import { describe, expect, it } from "vitest";
import { inline, renderMarkdown, stripMarkdown } from "../../src/player/markdown.js";

describe("renderMarkdown", () => {
  it("never renders raw HTML", () => {
    expect(renderMarkdown("<script>alert(1)</script>")).toBe("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
    expect(renderMarkdown('<img src=x onerror="alert(1)">')).not.toContain("<img");
  });

  it("drops unsafe link targets but keeps the text", () => {
    expect(renderMarkdown("[click](javascript:alert(1))")).toBe("<p>click</p>");
    expect(renderMarkdown("[x](data:text/html,hi)")).toBe("<p>x</p>");
  });

  it("opens external links in a new tab without leaking the opener", () => {
    expect(renderMarkdown("[docs](https://example.com/a?b=1&c=2)")).toBe(
      '<p><a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">docs</a></p>',
    );
    expect(renderMarkdown("[here](#/review)")).toBe('<p><a href="#/review">here</a></p>');
  });

  it("escapes code spans and never formats inside them", () => {
    expect(renderMarkdown("Use `a<b && **c**`")).toBe("<p>Use <code>a&lt;b &amp;&amp; **c**</code></p>");
  });

  it("renders lists, quotes, headings and fenced code", () => {
    expect(renderMarkdown("- one\n- two\n  continued")).toBe("<ul><li>one</li><li>two continued</li></ul>");
    expect(renderMarkdown("1. a\n2. b")).toBe("<ol><li>a</li><li>b</li></ol>");
    expect(renderMarkdown("> careful")).toBe("<blockquote><p>careful</p></blockquote>");
    expect(renderMarkdown("## Title")).toBe("<h5>Title</h5>");
    expect(renderMarkdown("```ts\nconst a = 1 < 2;\n```")).toBe('<pre class="ps-md-code" data-lang="ts"><code>const a = 1 &lt; 2;</code></pre>');
  });

  it("formats emphasis without breaking snake_case words", () => {
    expect(renderMarkdown("**bold** and *it* and snake_case_name")).toBe("<p><strong>bold</strong> and <em>it</em> and snake_case_name</p>");
  });

  it("separates paragraphs and joins wrapped lines", () => {
    expect(renderMarkdown("one\ntwo\n\nthree")).toBe("<p>one two</p><p>three</p>");
  });

  it("links code spans that name something in the story", () => {
    const html = inline("see `src/a.ts` and `other`", { resolveCode: (c) => (c === "src/a.ts" ? "#/file/src-a-ts" : null) });
    expect(html).toBe('see <a class="ps-code-link" href="#/file/src-a-ts"><code>src/a.ts</code></a> and <code>other</code>');
  });

  it("strips markdown for plain text", () => {
    expect(stripMarkdown("**a** `b` [c](https://x)")).toBe("a b c");
  });
});
