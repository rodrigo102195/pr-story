/**
 * The PR Story player application: layout, routing, guided navigation, progress and shortcuts.
 * It depends only on the StoryDocument contract; it knows nothing about how a story was made.
 */
import type { StoryDocument } from "../schemas/story.js";
import { renderChapter } from "./components/chapter.js";
import type { PlayerContext } from "./components/common.js";
import { renderPanel } from "./components/explanation.js";
import { renderFileView } from "./components/file-view.js";
import { renderHelp } from "./components/help.js";
import { renderOverview } from "./components/overview.js";
import { renderReview } from "./components/review.js";
import { renderSidebar } from "./components/sidebar.js";
import { copyText, clear, h, icon, prefersReducedMotion } from "./dom.js";
import { sourceText } from "./code-viewer/rows.js";
import { buildModel, type StoryModel } from "./model.js";
import { actionForKey, type Action } from "./navigation/keyboard.js";
import { formatRoute, parseHash, type Route } from "./navigation/router.js";
import { buildSteps, chapterStep, nextStep, previousStep, stepIndexForRoute, type Step } from "./navigation/steps.js";
import { ProgressStore, safeStorage, type StorageLike } from "./state.js";

const THEME_KEY = "pr-story:theme";

export interface AppOptions {
  storage?: StorageLike | null;
  /** Window to bind to (tests pass a jsdom window). */
  window?: Window;
}

export class PlayerApp {
  readonly model: StoryModel;
  readonly steps: Step[];
  readonly progress: ProgressStore;
  private readonly win: Window;
  private readonly storage: StorageLike | null;
  private route: Route = { view: "overview" };
  private stepIndex: number | null = 0;
  private lastStepIndex = 0;
  private fileFilter = "";
  private renderedPageKey = "";
  private helpOpen: HTMLElement | null = null;

  private readonly root: HTMLElement;
  private readonly sidebar: HTMLElement;
  private readonly content: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly topbar: HTMLElement;
  private readonly ctx: PlayerContext;

  constructor(
    private readonly mount: HTMLElement,
    story: StoryDocument,
    options: AppOptions = {},
  ) {
    this.win = options.window ?? window;
    this.storage = options.storage === undefined ? safeStorage() : options.storage;
    this.model = buildModel(story);
    this.steps = buildSteps(this.model);
    this.progress = new ProgressStore(this.model.storageKey, this.storage);
    this.ctx = {
      model: this.model,
      progress: this.progress,
      navigate: (route) => this.navigate(route),
      refresh: () => this.render(true),
    };

    this.sidebar = h("aside", { class: "ps-sidebar", id: "ps-sidebar" });
    this.topbar = h("header", { class: "ps-topbar" });
    this.content = h("div", { class: "ps-content", id: "ps-content", tabindex: "-1" });
    this.panel = h("aside", { class: "ps-panel", id: "ps-panel", "aria-label": "Explanation" });
    this.root = h(
      "div",
      { class: "ps-app" },
      h("a", { class: "ps-skip", href: "#ps-content", onclick: (e: Event) => (e.preventDefault(), this.content.focus()) }, "Skip to content"),
      this.sidebar,
      h("main", { class: "ps-main" }, this.topbar, this.content),
      this.panel,
      h("div", { class: "ps-scrim", onclick: () => this.root.classList.remove("sidebar-open") }),
    );
  }

  start(): void {
    clear(this.mount);
    this.mount.appendChild(this.root);
    this.applyTheme(this.storage?.getItem(THEME_KEY) ?? null);
    this.progress.onChange(() => this.onProgressChange());
    this.win.addEventListener("hashchange", () => this.onHashChange());
    this.win.document.addEventListener("keydown", (event) => this.onKey(event));
    this.win.document.title = `${this.model.story.pullRequest.title} · PR Story`;
    this.onHashChange();
  }

  // --- Routing ---------------------------------------------------------------

  navigate(route: Route): void {
    const hash = formatRoute(route);
    if (this.win.location.hash === hash) this.render();
    else this.win.location.hash = hash;
  }

  currentRoute(): Route {
    return this.route;
  }

  private onHashChange(): void {
    this.route = this.normalize(parseHash(this.win.location.hash));
    this.render();
  }

  /** Unknown ids fall back to the overview so stale links never show a broken page. */
  private normalize(route: Route): Route {
    if (route.view === "chapter") {
      const chapter = this.model.chapters[this.model.chapterIndex.get(route.chapterId) ?? -1];
      if (!chapter) return { view: "overview" };
      if (route.sectionId && !chapter.sections.some((s) => s.id === route.sectionId)) return { ...route, sectionId: null };
    }
    if (route.view === "file" && !this.model.files.has(route.fileId)) return { view: "overview" };
    return route;
  }

  // --- Rendering -------------------------------------------------------------

  render(force = false): void {
    const route = this.route;
    this.stepIndex = stepIndexForRoute(this.steps, this.model, route);
    if (this.stepIndex !== null) {
      this.lastStepIndex = this.stepIndex;
      this.progress.visit(this.steps[this.stepIndex]!.key);
    }

    const pageKey = route.view === "chapter" ? `chapter:${route.chapterId}` : formatRoute(route);
    const samePage = pageKey === this.renderedPageKey && !force;
    if (!samePage) {
      clear(this.content);
      this.content.appendChild(this.renderPage(route));
      this.renderedPageKey = pageKey;
    }

    if (route.view === "chapter") {
      const sectionId = route.sectionId ?? this.model.chapters[this.model.chapterIndex.get(route.chapterId)!]?.sections[0]?.id ?? null;
      this.content.querySelectorAll<HTMLElement>(".ps-code-card[data-section]").forEach((card) => card.classList.toggle("is-active", card.dataset.section === sectionId));
      if (route.sectionId) this.scrollTo(this.content.querySelector(`#section-${cssEscape(route.sectionId)}`), samePage);
      else if (!samePage) this.content.scrollTop = 0;
    } else if (route.view === "file" && route.line) {
      this.scrollTo(this.content.querySelector(`#L${route.line}`), false, "center");
    } else if (!samePage) {
      this.content.scrollTop = 0;
    }

    this.renderSidebar();
    this.renderTopbar();
    clear(this.panel);
    this.panel.appendChild(renderPanel(this.ctx, route));
    this.panel.scrollTop = 0;
    this.root.classList.remove("sidebar-open");
    this.root.dataset.view = route.view;
  }

  private renderPage(route: Route): HTMLElement {
    switch (route.view) {
      case "chapter": {
        const chapter = this.model.chapters[this.model.chapterIndex.get(route.chapterId)!]!;
        return renderChapter(this.ctx, chapter, route.sectionId);
      }
      case "file":
        return renderFileView(this.ctx, this.model.files.get(route.fileId)!, route.line);
      case "review":
        return renderReview(this.ctx);
      default:
        return renderOverview(this.ctx);
    }
  }

  private renderSidebar(): void {
    const scroll = this.sidebar.scrollTop;
    const focusedFilter = this.win.document.activeElement?.id === "ps-file-filter";
    clear(this.sidebar);
    this.sidebar.appendChild(
      renderSidebar(this.ctx, {
        route: this.route,
        steps: this.steps,
        stepIndex: this.stepIndex,
        fileFilter: this.fileFilter,
        onFilter: (value) => {
          this.fileFilter = value;
          this.renderSidebar();
        },
      }),
    );
    this.sidebar.scrollTop = scroll;
    if (focusedFilter) {
      const input = this.sidebar.querySelector<HTMLInputElement>("#ps-file-filter");
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    }
  }

  private renderTopbar(): void {
    const prev = previousStep(this.steps, this.stepIndex, this.lastStepIndex);
    const next = nextStep(this.steps, this.stepIndex, this.lastStepIndex);
    const position = this.stepIndex ?? this.lastStepIndex;
    const crumb = this.breadcrumb();
    const button = (step: Step | null, label: string, iconName: "prev" | "next", primary: boolean) =>
      h(
        "button",
        {
          class: `ps-btn${primary ? " ps-btn-primary" : ""}`,
          type: "button",
          disabled: !step,
          title: `${label} (${iconName === "next" ? "→" : "←"})`,
          onclick: () => step && this.navigate(step.route),
        },
        iconName === "prev" ? icon("prev") : null,
        h("span", { class: "ps-btn-text" }, label),
        iconName === "next" ? icon("next") : null,
      );

    clear(this.topbar);
    this.topbar.append(
      h("button", { class: "ps-icon-btn ps-menu-btn", type: "button", "aria-label": "Open navigation", "aria-controls": "ps-sidebar", onclick: () => this.root.classList.toggle("sidebar-open") }, icon("menu")),
      h("div", { class: "ps-crumb" }, crumb),
      h(
        "div",
        { class: "ps-stepper" },
        h("span", { class: "ps-step-count", "aria-live": "polite" }, this.stepIndex === null ? "Free navigation" : `Step ${position + 1} of ${this.steps.length}`),
        button(prev, "Previous", "prev", false),
        button(next, next?.key === "review" ? "Checklist" : "Next", "next", true),
      ),
      h(
        "div",
        { class: "ps-tools" },
        h("button", { class: "ps-icon-btn ps-panel-btn", type: "button", "aria-label": "Toggle explanation panel (e)", title: "Toggle explanation panel (e)", "aria-controls": "ps-panel", onclick: () => this.root.classList.toggle("panel-hidden") }, icon("panel")),
        h("button", { class: "ps-icon-btn", type: "button", "aria-label": "Toggle theme (t)", title: "Toggle theme (t)", onclick: () => this.toggleTheme() }, icon(this.isDark() ? "sun" : "moon")),
        h("button", { class: "ps-icon-btn", type: "button", "aria-label": "Keyboard shortcuts (?)", title: "Keyboard shortcuts (?)", onclick: () => this.toggleHelp() }, icon("keyboard")),
      ),
    );
  }

  private breadcrumb(): HTMLElement {
    const r = this.route;
    if (r.view === "chapter") {
      const index = this.model.chapterIndex.get(r.chapterId)!;
      return h("span", null, h("span", { class: "ps-muted" }, `Chapter ${index + 1}`), " ", this.model.chapters[index]!.title);
    }
    if (r.view === "file") return h("span", null, h("span", { class: "ps-muted" }, "File"), " ", this.model.files.get(r.fileId)!.path);
    if (r.view === "review") return h("span", null, "Review checklist");
    return h("span", null, "Overview");
  }

  private scrollTo(el: Element | null, smooth: boolean, block: ScrollLogicalPosition = "start"): void {
    if (!el || typeof (el as HTMLElement).scrollIntoView !== "function") return;
    (el as HTMLElement).scrollIntoView({ behavior: smooth && !prefersReducedMotion() ? "smooth" : "auto", block });
  }

  private onProgressChange(): void {
    this.renderSidebar();
    this.content.querySelectorAll<HTMLInputElement>("input[data-intention]").forEach((box) => {
      box.checked = this.progress.checked.has(box.dataset.intention!);
    });
    this.root.querySelectorAll<HTMLElement>(".ps-intent[data-intention]").forEach((card) => card.classList.toggle("is-checked", this.progress.checked.has(card.dataset.intention!)));
    this.panel.querySelectorAll<HTMLInputElement>("input[data-intention]").forEach((box) => {
      box.checked = this.progress.checked.has(box.dataset.intention!);
    });
  }

  // --- Actions ---------------------------------------------------------------

  perform(action: Action): void {
    if (typeof action === "object") {
      const chapter = this.model.chapters[action.chapter];
      if (chapter) this.navigate({ view: "chapter", chapterId: chapter.id, sectionId: null });
      return;
    }
    switch (action) {
      case "next": {
        const step = nextStep(this.steps, this.stepIndex, this.lastStepIndex);
        if (step) this.navigate(step.route);
        break;
      }
      case "previous": {
        const step = previousStep(this.steps, this.stepIndex, this.lastStepIndex);
        if (step) this.navigate(step.route);
        break;
      }
      case "next-chapter":
      case "previous-chapter": {
        const step = chapterStep(this.steps, this.model, this.stepIndex ?? this.lastStepIndex, action === "next-chapter" ? 1 : -1);
        if (step) this.navigate(step.route);
        break;
      }
      case "overview":
        this.navigate({ view: "overview" });
        break;
      case "review":
        this.navigate({ view: "review" });
        break;
      case "copy":
        void this.copyActiveSection();
        break;
      case "toggle-panel":
        this.root.classList.toggle("panel-hidden");
        break;
      case "toggle-theme":
        this.toggleTheme();
        break;
      case "filter-files": {
        this.root.classList.add("sidebar-open");
        this.sidebar.querySelector<HTMLInputElement>("#ps-file-filter")?.focus();
        break;
      }
      case "help":
        this.toggleHelp();
        break;
      case "escape":
        if (this.helpOpen) this.toggleHelp();
        this.root.classList.remove("sidebar-open");
        if ((this.win.document.activeElement as HTMLElement | null)?.id === "ps-file-filter") (this.win.document.activeElement as HTMLElement).blur();
        break;
    }
  }

  private onKey(event: KeyboardEvent): void {
    const action = actionForKey(event);
    if (!action) return;
    if (this.helpOpen && action !== "escape" && action !== "help") return;
    event.preventDefault();
    this.perform(action);
  }

  private async copyActiveSection(): Promise<void> {
    if (this.route.view !== "chapter") return;
    const chapter = this.model.chapters[this.model.chapterIndex.get(this.route.chapterId)!]!;
    const sectionId = this.route.sectionId ?? chapter.sections[0]?.id;
    const entry = sectionId ? this.model.sections.get(sectionId) : undefined;
    if (!entry) return;
    const file = this.model.files.get(entry.section.fileId)!;
    await copyText(sourceText(file, entry.section.startLine, entry.section.endLine));
    const label = this.content.querySelector(`#section-${cssEscape(entry.section.id)} .ps-btn-text`);
    if (label) {
      label.textContent = "Copied";
      setTimeout(() => (label.textContent = "Copy"), 1600);
    }
  }

  private toggleHelp(): void {
    if (this.helpOpen) {
      this.helpOpen.remove();
      this.helpOpen = null;
      return;
    }
    this.helpOpen = renderHelp(() => this.toggleHelp());
    this.root.appendChild(this.helpOpen);
    this.helpOpen.querySelector<HTMLButtonElement>("button")?.focus();
  }

  // --- Theme -----------------------------------------------------------------

  private isDark(): boolean {
    const explicit = this.win.document.documentElement.dataset.theme;
    if (explicit) return explicit === "dark";
    return typeof this.win.matchMedia === "function" && this.win.matchMedia("(prefers-color-scheme: dark)").matches;
  }

  private applyTheme(theme: string | null): void {
    if (theme === "dark" || theme === "light") this.win.document.documentElement.dataset.theme = theme;
  }

  private toggleTheme(): void {
    const next = this.isDark() ? "light" : "dark";
    this.applyTheme(next);
    try {
      this.storage?.setItem(THEME_KEY, next);
    } catch {
      // ignore
    }
    this.renderTopbar();
  }
}

function cssEscape(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`);
}
