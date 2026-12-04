/**
 * Splits highlighter HTML into one fragment per source line. Highlighters emit nested <span>s
 * that can cross line breaks (block comments, template strings); each line closes the spans
 * that are open at its end and the next line reopens them, so every fragment is well formed.
 */
export function splitHighlightedHtml(html: string): string[] {
  const lines: string[] = [];
  const open: string[] = [];
  let current = "";
  const tokens = html.match(/<span[^>]*>|<\/span>|[^<]+|</g) ?? [];
  for (const token of tokens) {
    if (token.startsWith("<span")) {
      open.push(token);
      current += token;
    } else if (token === "</span>") {
      open.pop();
      current += token;
    } else {
      const pieces = token.split("\n");
      pieces.forEach((piece, i) => {
        if (i > 0) {
          lines.push(current + "</span>".repeat(open.length));
          current = open.join("");
        }
        current += piece;
      });
    }
  }
  lines.push(current + "</span>".repeat(open.length));
  return lines;
}
