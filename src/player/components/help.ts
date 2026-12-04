import { h, icon } from "../dom.js";
import { SHORTCUTS } from "../navigation/keyboard.js";

/** An in-page dialog (no browser modal dialogs) listing keyboard shortcuts. */
export function renderHelp(onClose: () => void): HTMLElement {
  const dialog = h(
    "div",
    { class: "ps-overlay", role: "dialog", "aria-modal": "true", "aria-labelledby": "ps-help-title" },
    h(
      "div",
      { class: "ps-dialog" },
      h(
        "header",
        { class: "ps-dialog-head" },
        h("h2", { id: "ps-help-title", class: "ps-h2" }, icon("keyboard"), "Keyboard shortcuts"),
        h("button", { class: "ps-icon-btn", type: "button", "aria-label": "Close", onclick: onClose }, icon("close")),
      ),
      h(
        "dl",
        { class: "ps-shortcuts" },
        SHORTCUTS.map((s) => h("div", { class: "ps-shortcut" }, h("dt", null, s.keys.map((k) => h("kbd", null, k))), h("dd", null, s.description))),
      ),
    ),
  );
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) onClose();
  });
  return dialog;
}
