import { h, icon } from "../dom.js";
import type { Route } from "../navigation/router.js";
import { progress, type Step } from "../navigation/steps.js";
import { href, pathLabel, statusBadge, type PlayerContext } from "./common.js";

export interface SidebarState {
  route: Route;
  steps: Step[];
  stepIndex: number | null;
  fileFilter: string;
  onFilter(value: string): void;
}

function barFill(ratio: number): HTMLElement {
  const fill = h("span", { class: "ps-bar-fill" });
  fill.style.width = `${Math.round(ratio * 1000) / 10}%`; // CSSOM, allowed by the document's CSP
  return fill;
}

export function renderSidebar(ctx: PlayerContext, state: SidebarState): HTMLElement {
  const { model } = ctx;
  const pr = model.story.pullRequest;
  const route = state.route;
  const p = progress(state.steps, ctx.progress.visited);
  const checks = model.story.reviewIntentions.length;
  const checked = model.story.reviewIntentions.filter((i) => ctx.progress.checked.has(i.id)).length;

  const activeChapterId = route.view === "chapter" ? route.chapterId : null;
  const activeSectionId =
    route.view === "chapter" ? route.sectionId ?? model.chapters[model.chapterIndex.get(route.chapterId) ?? -1]?.sections[0]?.id ?? null : null;

  const navItem = (target: Route, label: string, iconName: string, active: boolean, extra?: HTMLElement | null) =>
    h("a", { class: `ps-nav-item${active ? " is-active" : ""}`, href: href(target), "aria-current": active ? "page" : null }, icon(iconName), h("span", { class: "ps-nav-label" }, label), extra ?? null);

  const chapterList = h(
    "ol",
    { class: "ps-chapters" },
    model.chapters.map((chapter, ci) => {
      const keys = chapter.sections.length ? chapter.sections.map((s) => `s:${s.id}`) : [`c:${chapter.id}`];
      const done = keys.every((k) => ctx.progress.visited.has(k));
      const started = keys.some((k) => ctx.progress.visited.has(k));
      const active = chapter.id === activeChapterId;
      return h(
        "li",
        { class: `ps-chapter${active ? " is-active" : ""}${done ? " is-done" : started ? " is-started" : ""}` },
        h(
          "a",
          { class: "ps-chapter-link", href: href({ view: "chapter", chapterId: chapter.id, sectionId: null }), "aria-current": active ? "page" : null },
          h("span", { class: "ps-chapter-num", "aria-hidden": "true" }, done ? icon("check") : String(ci + 1)),
          h("span", { class: "ps-chapter-title" }, chapter.title),
        ),
        active && chapter.sections.length > 1
          ? h(
              "ol",
              { class: "ps-sections" },
              chapter.sections.map((section, si) =>
                h(
                  "li",
                  null,
                  h(
                    "a",
                    {
                      class: `ps-section-link${section.id === activeSectionId ? " is-active" : ""}${ctx.progress.visited.has(`s:${section.id}`) ? " is-visited" : ""}`,
                      href: href({ view: "chapter", chapterId: chapter.id, sectionId: section.id }),
                    },
                    h("span", { class: "ps-section-num" }, `${ci + 1}.${si + 1}`),
                    h("span", null, section.title),
                  ),
                ),
              ),
            )
          : null,
      );
    }),
  );

  const filter = state.fileFilter.trim().toLowerCase();
  const files = model.fileOrder.filter((f) => !filter || f.path.toLowerCase().includes(filter));
  const filterInput = h("input", {
    class: "ps-filter",
    type: "search",
    placeholder: "Filter files…",
    "aria-label": "Filter files",
    value: state.fileFilter,
    id: "ps-file-filter",
  }) as HTMLInputElement;
  filterInput.addEventListener("input", () => state.onFilter(filterInput.value));

  const activeFileId = route.view === "file" ? route.fileId : null;
  const fileList = h(
    "ul",
    { class: "ps-files" },
    files.map((file) => {
      const sections = model.sectionsByFile.get(file.id)?.length ?? 0;
      return h(
        "li",
        null,
        h(
          "a",
          {
            class: `ps-file-link${file.id === activeFileId ? " is-active" : ""}${sections === 0 && file.status !== "context" ? " is-uncovered" : ""}`,
            href: href({ view: "file", fileId: file.id, line: null }),
            title: sections === 0 ? `${file.path}: not explained by any chapter` : `${file.path}: explained in ${sections} section${sections === 1 ? "" : "s"}`,
          },
          statusBadge(file.status),
          pathLabel(file.path),
          file.status === "context"
            ? null
            : h("span", { class: "ps-file-stats" }, h("span", { class: "ps-add" }, `+${file.stats.additions}`), h("span", { class: "ps-del" }, `−${file.stats.deletions}`)),
        ),
      );
    }),
    files.length === 0 ? h("li", { class: "ps-empty" }, "No matching files") : null,
  );

  return h(
    "nav",
    { class: "ps-sidebar-inner", "aria-label": "Story navigation" },
    h(
      "header",
      { class: "ps-brand" },
      h("a", { class: "ps-repo", href: pr.url, target: "_blank", rel: "noopener noreferrer" }, `${pr.owner}/${pr.repo}`, h("span", { class: "ps-repo-num" }, `#${pr.number}`)),
      h("p", { class: "ps-brand-title" }, pr.title),
    ),
    h(
      "div",
      { class: "ps-progress", role: "group", "aria-label": "Review progress" },
      h(
        "div",
        { class: "ps-progress-row" },
        h("span", null, "Story"),
        h("span", { class: "ps-progress-value" }, `${Math.round(p.ratio * 100)}%`),
      ),
      h("div", { class: "ps-bar", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": p.total, "aria-valuenow": p.visited, "aria-label": "Story steps read" }, barFill(p.ratio)),
      checks > 0
        ? h(
            "div",
            { class: "ps-progress-row ps-progress-checks" },
            h("span", null, "Checks"),
            h("span", { class: "ps-progress-value" }, `${checked} / ${checks}`),
          )
        : null,
    ),
    h(
      "div",
      { class: "ps-nav-group" },
      navItem({ view: "overview" }, "Overview", "book", route.view === "overview"),
      navItem({ view: "review" }, "Review checklist", "shield", route.view === "review", checks ? h("span", { class: "ps-count" }, `${checked}/${checks}`) : null),
    ),
    h("h3", { class: "ps-nav-heading" }, "Chapters"),
    chapterList,
    h("h3", { class: "ps-nav-heading" }, "Files", h("span", { class: "ps-count" }, String(model.story.files.length))),
    filterInput,
    fileList,
  );
}
