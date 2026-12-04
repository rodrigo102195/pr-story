import type { WebhookEvent } from "./deliver";

export interface DeadLetter {
  event: WebhookEvent;
  reason: string;
  failedAt: string;
}

export interface DeadLetterStore {
  insert(entry: DeadLetter): Promise<void>;
}

/** Keeps events that could not be delivered so operators can inspect and replay them. */
export class DeadLetterQueue {
  constructor(
    private readonly store: DeadLetterStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async push(event: WebhookEvent, reason: string): Promise<void> {
    await this.store.insert({ event, reason, failedAt: this.now().toISOString() });
  }
}
