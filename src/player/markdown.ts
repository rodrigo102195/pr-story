/**
 * A small, safe Markdown renderer for AI-written text.
 *
 * Supports paragraphs, headings (rendered at h4/h5), bullet and numbered lists, block quotes,
 * fenced code, inline code, bold, italic and links. Everything is HTML-escaped first; raw HTML
 * in the source is shown as text. Links are allowed only for http(s) and in-document (#) targets.
 */
import { escapeHtml } from "./dom.js";

export interface MarkdownOptions {
  /** Turns `inline code` that names something in the story (e.g. a file path) into an in-document link. */
  resolveCode?: (code: string) => string | null;
}

export function renderMarkdown(source: string, options: MarkdownOptions = {}): string {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;

  const isBlank = (l: string) => l.trim() === "";
  const isFence = (l: string) => /^\s*```/.test(l);
  const isBullet = (l: string) => /^\s*[-*+]\s+/.test(l);
  const isOrdered = (l: string) => /^\s*\d+[.)]\s+/.test(l);
  const isQuote = (l: string) => /^\s*>/.test(l);
  const isHeading = (l: string) => /^\s*#{1,6}\s+/.test(l);

  while (i < lines.length) {
    const line = lines[i]!;
    if (isBlank(line)) {
      i++;
      continue;
    }
    if (isFence(line)) {
      const lang = line.trim().slice(3).trim();
      const body: string[] = [];
      i++;
      while (i < lines.length && !isFence(lines[i]!)) body.push(lines[i++]!);
      i++; // closing fence (or end)
      out.push(`<pre class="ps-md-code"${lang ? ` data-lang="${escapeHtml(lang)}"` : ""}><code>${escapeHtml(body.join("\n"))}</code></pre>`);
      continue;
    }
    if (isHeading(line)) {
      const m = /^\s*(#{1,6})\s+(.*)$/.exec(line)!;
      const level = Math.min(5, m[1]!.length + 3);
      out.push(`<h${level}>${inline(m[2]!.replace(/\s+#+\s*$/, ""), options)}</h${level}>`);
      i++;
      continue;
    }
    if (isQuote(line)) {
      const body: string[] = [];
      while (i < lines.length && isQuote(lines[i]!)) body.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      out.push(`<blockquote>${renderMarkdown(body.join("\n"), options)}</blockquote>`);
      continue;
    }
    if (isBullet(line) || isOrdered(line)) {
      const ordered = isOrdered(line);
      const items: string[] = [];
      let current: string[] = [];
      const flush = () => {
        if (current.length) items.push(current.join(" "));
        current = [];
      };
      while (i < lines.length) {
        const l = lines[i]!;
        if ((ordered ? isOrdered(l) : isBullet(l))) {
          flush();
          current.push(l.replace(ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/, ""));
          i++;
        } else if (!isBlank(l) && /^\s{2,}\S/.test(l) && current.length) {
          current.push(l.trim()); // continuation line
          i++;
        } else break;
      }
      flush();
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>${items.map((it) => `<li>${inline(it, options)}</li>`).join("")}</${tag}>`);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && !isBlank(lines[i]!) && !isFence(lines[i]!) && !isHeading(lines[i]!) && !isQuote(lines[i]!) && !isBullet(lines[i]!) && !isOrdered(lines[i]!)) {
      para.push(lines[i++]!.trim());
    }
    out.push(`<p>${inline(para.join(" "), options)}</p>`);
  }
  return out.join("");
}

const SAFE_URL = /^(https?:\/\/|#)/i;

export function inline(text: string, options: MarkdownOptions = {}): string {
  // Split out code spans first so their content is never treated as markup.
  const parts = text.split(/(`[^`]+`)/g);
  return parts
    .map((part) => {
      if (/^`[^`]+`$/.test(part)) {
        const code = part.slice(1, -1);
        const target = options.resolveCode?.(code) ?? null;
        const codeHtml = `<code>${escapeHtml(code)}</code>`;
        return target ? `<a class="ps-code-link" href="${escapeHtml(target)}">${codeHtml}</a>` : codeHtml;
      }
      let s = escapeHtml(part);
      s = s.replace(/\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g, (_m, label: string, url: string) => {
        const raw = url.replace(/&amp;/g, "&");
        if (!SAFE_URL.test(raw)) return label;
        const external = raw.startsWith("#") ? "" : ' target="_blank" rel="noopener noreferrer"';
        return `<a href="${url}"${external}>${label}</a>`;
      });
      s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_]+)__/g, "<strong>$1</strong>");
      s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>").replace(/(^|[^_\w])_([^_\s][^_]*?)_(?!\w)/g, "$1<em>$2</em>");
      return s;
    })
    .join("");
}

/** Plain-text version (for titles, aria labels). */
export function stripMarkdown(text: string): string {
  return text.replace(/`([^`]+)`/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
}
