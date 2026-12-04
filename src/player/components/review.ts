import { h, icon } from "../dom.js";
import { confidenceBadge, intentionCard, levelPill, md, refList, sectionHeading, type PlayerContext } from "./common.js";

const PRIORITIES = ["high", "medium", "low"] as const;
const STATUS_TEXT = { covered: "Covered", partial: "Partially covered", missing: "Not covered", unknown: "Unknown" } as const;
const KIND_TEXT = { assumption: "Assumptions", unverified: "Not verified", question: "Questions for the author", "context-limit": "Limits of the analysis" } as const;

export function renderReview(ctx: PlayerContext): HTMLElement {
  const { model } = ctx;
  const { story } = model;
  const total = story.reviewIntentions.length;
  const checked = story.reviewIntentions.filter((i) => ctx.progress.checked.has(i.id)).length;

  return h(
    "article",
    { class: "ps-page ps-review" },
    h(
      "header",
      { class: "ps-chapter-head" },
      h("p", { class: "ps-eyebrow" }, "Final step"),
      h("h1", { class: "ps-h1" }, "Before you approve"),
      h(
        "p",
        { class: "ps-lead" },
        total
          ? `Work through the ${total} check${total === 1 ? "" : "s"} below. Each one says why it matters and where the evidence is. ${checked} of ${total} done.`
          : "No specific checks were generated for this pull request.",
      ),
    ),
    total
      ? h(
          "section",
          { class: "ps-section-block" },
          sectionHeading("Review checks", "shield"),
          ...PRIORITIES.map((p) => {
            const items = story.reviewIntentions.filter((i) => i.priority === p);
            if (items.length === 0) return null;
            return h("div", { class: "ps-intent-group" }, h("h3", { class: "ps-h3" }, levelPill("priority", p)), h("div", { class: "ps-intents" }, items.map((i) => intentionCard(ctx, i))));
          }),
        )
      : null,
    story.risks.length
      ? h(
          "section",
          { class: "ps-section-block" },
          sectionHeading("Risks", "alert"),
          h(
            "div",
            { class: "ps-risks" },
            story.risks.map((r) =>
              h(
                "article",
                { class: `ps-risk ps-risk-${r.severity}` },
                h("header", { class: "ps-risk-head" }, h("h3", { class: "ps-h3" }, r.title), h("span", { class: "ps-risk-badges" }, levelPill("severity", r.severity), confidenceBadge(r.confidence))),
                md(model, r.description),
                r.mitigation.trim() ? h("div", { class: "ps-mitigation" }, h("strong", null, "Mitigation: "), md(model, r.mitigation, "ps-prose ps-inline-prose")) : null,
                refList(ctx, r.evidence),
              ),
            ),
          ),
        )
      : null,
    h(
      "section",
      { class: "ps-section-block" },
      sectionHeading("Testing", "check"),
      story.testing.summary.trim() ? md(model, story.testing.summary) : null,
      story.testing.behaviors.length
        ? h(
            "div",
            { class: "ps-table-wrap" },
            h(
              "table",
              { class: "ps-table" },
              h("thead", null, h("tr", null, h("th", null, "Behavior"), h("th", null, "Status"), h("th", null, "Evidence"))),
              h(
                "tbody",
                null,
                story.testing.behaviors.map((b) =>
                  h("tr", null, h("td", null, b.behavior), h("td", null, h("span", { class: `ps-pill ps-test-${b.status}` }, STATUS_TEXT[b.status])), h("td", null, refList(ctx, b.evidence) ?? h("span", { class: "ps-muted" }, "—"))),
                ),
              ),
            ),
          )
        : null,
      story.testing.gaps.length ? h("div", { class: "ps-gaps" }, h("h3", { class: "ps-h3" }, "Gaps"), h("ul", { class: "ps-panel-list" }, story.testing.gaps.map((g) => h("li", null, md(model, g, "ps-prose ps-inline-prose"))))) : null,
    ),
    story.uncertainties.length
      ? h(
          "section",
          { class: "ps-section-block" },
          sectionHeading("What the story could not establish", "info"),
          h(
            "p",
            { class: "ps-muted" },
            "These are assumptions and open questions, kept separate from verified facts. Confirm them with the author or the code.",
          ),
          ...(Object.keys(KIND_TEXT) as (keyof typeof KIND_TEXT)[]).map((kind) => {
            const items = story.uncertainties.filter((u) => u.kind === kind);
            if (items.length === 0) return null;
            return h(
              "div",
              { class: "ps-uncertain-group" },
              h("h3", { class: "ps-h3" }, KIND_TEXT[kind]),
              h("ul", { class: "ps-uncertain" }, items.map((u) => h("li", null, md(model, u.statement), u.reason.trim() ? h("p", { class: "ps-muted ps-small" }, u.reason) : null))),
            );
          }),
        )
      : null,
    h(
      "footer",
      { class: "ps-chapter-foot" },
      h(
        "button",
        {
          class: "ps-btn ps-btn-ghost",
          type: "button",
          onclick: () => {
            ctx.progress.reset();
            ctx.refresh();
          },
        },
        icon("close"),
        "Reset my progress for this pull request",
      ),
    ),
  );
}
