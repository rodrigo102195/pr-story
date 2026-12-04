import { h, icon } from "../dom.js";
import { capitalize, href, md, mdInline, sectionHeading, type PlayerContext } from "./common.js";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function renderOverview(ctx: PlayerContext): HTMLElement {
  const { model } = ctx;
  const { story } = model;
  const pr = story.pullRequest;
  const o = story.overview;
  const first = model.chapters[0];

  const stat = (value: string, label: string, cls = "") => h("div", { class: `ps-stat ${cls}` }, h("span", { class: "ps-stat-value" }, value), h("span", { class: "ps-stat-label" }, label));

  return h(
    "article",
    { class: "ps-page ps-overview" },
    h(
      "header",
      { class: "ps-hero" },
      h(
        "p",
        { class: "ps-eyebrow" },
        h("span", { class: `ps-pill ps-state-${pr.state}` }, pr.isDraft ? "Draft" : capitalize(pr.state)),
        h("span", null, `${pr.owner}/${pr.repo} · #${pr.number}`),
        h("span", null, `by ${pr.author.login}`),
        h("span", null, formatDate(pr.createdAt)),
      ),
      h("h1", { class: "ps-h1" }, pr.title),
      h("p", { class: "ps-lead" }, mdInline(model, o.headline)),
      h(
        "div",
        { class: "ps-stats" },
        stat(`+${pr.stats.additions}`, "added", "ps-add"),
        stat(`−${pr.stats.deletions}`, "removed", "ps-del"),
        stat(String(pr.stats.changedFiles), pr.stats.changedFiles === 1 ? "file" : "files"),
        stat(String(pr.stats.commits), pr.stats.commits === 1 ? "commit" : "commits"),
        stat(String(model.chapters.length), model.chapters.length === 1 ? "chapter" : "chapters"),
        h("div", { class: "ps-branches" }, h("code", null, pr.headRef), icon("next"), h("code", null, pr.baseRef)),
      ),
      first
        ? h(
            "div",
            { class: "ps-hero-actions" },
            h("a", { class: "ps-btn ps-btn-primary", href: href({ view: "chapter", chapterId: first.id, sectionId: null }) }, "Start the story", icon("next")),
            h("a", { class: "ps-btn", href: href({ view: "review" }) }, icon("shield"), "Review checklist"),
            h("a", { class: "ps-btn ps-btn-ghost", href: pr.url, target: "_blank", rel: "noopener noreferrer" }, icon("external"), "Pull request"),
          )
        : null,
    ),
    h(
      "div",
      { class: "ps-grid-2" },
      h("section", { class: "ps-card" }, h("h2", { class: "ps-card-title" }, "The problem"), md(model, o.problem)),
      h("section", { class: "ps-card" }, h("h2", { class: "ps-card-title" }, "The solution"), md(model, o.solution)),
    ),
    o.prerequisites.trim() || o.keyConcepts.length
      ? h(
          "section",
          { class: "ps-section-block" },
          sectionHeading("Before you read the code", "info"),
          o.prerequisites.trim() ? md(model, o.prerequisites) : null,
          o.keyConcepts.length
            ? h(
                "dl",
                { class: "ps-concepts" },
                o.keyConcepts.map((k) => h("div", { class: "ps-concept" }, h("dt", null, mdInline(model, k.term)), h("dd", null, md(model, k.explanation)))),
              )
            : null,
        )
      : null,
    h(
      "section",
      { class: "ps-section-block" },
      sectionHeading("Reading path", "book"),
      o.readingGuide.trim() ? md(model, o.readingGuide) : null,
      h(
        "ol",
        { class: "ps-path-list" },
        model.chapters.map((c, i) =>
          h(
            "li",
            null,
            h(
              "a",
              { class: "ps-path-item", href: href({ view: "chapter", chapterId: c.id, sectionId: null }) },
              h("span", { class: "ps-path-num" }, String(i + 1)),
              h(
                "span",
                { class: "ps-path-body" },
                h("span", { class: "ps-path-title" }, c.title),
                h("span", { class: "ps-path-goal" }, mdInline(model, c.goal)),
                c.whyHere.trim() ? h("span", { class: "ps-path-why" }, mdInline(model, c.whyHere)) : null,
              ),
              h("span", { class: "ps-path-count" }, `${c.sections.length} ${c.sections.length === 1 ? "section" : "sections"}`),
            ),
          ),
        ),
      ),
    ),
    pr.description.trim()
      ? h(
          "details",
          { class: "ps-details" },
          h("summary", null, "Pull request description, as written by the author"),
          md(model, pr.description),
        )
      : null,
  );
}
