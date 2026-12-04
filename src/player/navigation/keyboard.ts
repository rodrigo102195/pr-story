export type Action =
  | "next"
  | "previous"
  | "next-chapter"
  | "previous-chapter"
  | "overview"
  | "review"
  | "copy"
  | "toggle-panel"
  | "toggle-theme"
  | "filter-files"
  | "help"
  | "escape"
  | { chapter: number };

export const SHORTCUTS: { keys: string[]; description: string }[] = [
  { keys: ["→", "j", "n"], description: "Next step" },
  { keys: ["←", "k", "p"], description: "Previous step" },
  { keys: ["]"], description: "Next chapter" },
  { keys: ["["], description: "Previous chapter" },
  { keys: ["1–9"], description: "Jump to chapter" },
  { keys: ["o"], description: "Overview" },
  { keys: ["r"], description: "Review checklist" },
  { keys: ["c"], description: "Copy the active code section" },
  { keys: ["/"], description: "Filter files" },
  { keys: ["e"], description: "Toggle the explanation panel" },
  { keys: ["t"], description: "Toggle light / dark theme" },
  { keys: ["?"], description: "Show keyboard shortcuts" },
  { keys: ["Esc"], description: "Close dialogs and menus" },
];

export interface KeyLike {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  target?: EventTarget | null;
}

function isTyping(target: EventTarget | null | undefined): boolean {
  if (!target || typeof (target as HTMLElement).tagName !== "string") return false;
  const el = target as HTMLElement;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

/** Maps a key event to a player action, or null. Modifier combinations are left to the browser. */
export function actionForKey(event: KeyLike): Action | null {
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  if (event.key === "Escape") return "escape";
  if (isTyping(event.target)) return null;
  switch (event.key) {
    case "ArrowRight":
    case "j":
    case "n":
      return "next";
    case "ArrowLeft":
    case "k":
    case "p":
      return "previous";
    case "]":
      return "next-chapter";
    case "[":
      return "previous-chapter";
    case "o":
      return "overview";
    case "r":
      return "review";
    case "c":
      return "copy";
    case "e":
      return "toggle-panel";
    case "t":
      return "toggle-theme";
    case "/":
      return "filter-files";
    case "?":
      return "help";
  }
  if (/^[1-9]$/.test(event.key)) return { chapter: Number(event.key) - 1 };
  return null;
}
