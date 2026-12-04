/** Hash routes: deep-linkable, work on file:// URLs, and integrate with the browser's back button. */

export type Route =
  | { view: "overview" }
  | { view: "chapter"; chapterId: string; sectionId: string | null }
  | { view: "file"; fileId: string; line: number | null }
  | { view: "review" };

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  switch (parts[0]) {
    case "chapter":
      if (parts[1]) return { view: "chapter", chapterId: parts[1], sectionId: parts[2] ?? null };
      break;
    case "file":
      if (parts[1]) {
        const m = /^L(\d+)$/.exec(parts[2] ?? "");
        return { view: "file", fileId: parts[1], line: m ? Number(m[1]) : null };
      }
      break;
    case "review":
      return { view: "review" };
  }
  return { view: "overview" };
}

export function formatRoute(route: Route): string {
  switch (route.view) {
    case "overview":
      return "#/overview";
    case "review":
      return "#/review";
    case "chapter":
      return `#/chapter/${encodeURIComponent(route.chapterId)}${route.sectionId ? `/${encodeURIComponent(route.sectionId)}` : ""}`;
    case "file":
      return `#/file/${encodeURIComponent(route.fileId)}${route.line ? `/L${route.line}` : ""}`;
  }
}

export function sameRoute(a: Route, b: Route): boolean {
  return formatRoute(a) === formatRoute(b);
}
