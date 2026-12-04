/** Reviewer progress, persisted per pull request head commit in localStorage when available. */

export interface PersistedState {
  visited: string[];
  checked: string[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function safeStorage(): StorageLike | null {
  try {
    const storage = window.localStorage;
    const probe = "__pr_story_probe__";
    storage.setItem(probe, "1");
    storage.removeItem(probe);
    return storage;
  } catch {
    return null; // disabled storage, private mode, sandboxed frames
  }
}

export class ProgressStore {
  readonly visited = new Set<string>();
  readonly checked = new Set<string>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly key: string,
    private readonly storage: StorageLike | null,
  ) {
    const raw = storage?.getItem(key);
    if (raw) {
      try {
        const data = JSON.parse(raw) as Partial<PersistedState>;
        data.visited?.forEach((v) => this.visited.add(v));
        data.checked?.forEach((c) => this.checked.add(c));
      } catch {
        // corrupted entry: start fresh
      }
    }
  }

  onChange(listener: () => void): void {
    this.listeners.add(listener);
  }

  visit(stepKey: string): void {
    if (this.visited.has(stepKey)) return;
    this.visited.add(stepKey);
    this.save();
  }

  toggleCheck(intentionId: string, value?: boolean): void {
    const next = value ?? !this.checked.has(intentionId);
    if (next) this.checked.add(intentionId);
    else this.checked.delete(intentionId);
    this.save();
  }

  reset(): void {
    this.visited.clear();
    this.checked.clear();
    this.save();
  }

  private save(): void {
    try {
      this.storage?.setItem(this.key, JSON.stringify({ visited: [...this.visited], checked: [...this.checked] } satisfies PersistedState));
    } catch {
      // quota or access errors are not fatal
    }
    this.listeners.forEach((l) => l());
  }
}
