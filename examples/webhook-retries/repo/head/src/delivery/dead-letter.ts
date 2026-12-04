import type { WebhookEvent } from "./deliver";

export interface FailureDetails {
  reason: string;
  attempts: number;
  lastStatus: number | null;
}

export interface DeadLetter extends FailureDetails {
  event: WebhookEvent;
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

  async push(event: WebhookEvent, failure: FailureDetails): Promise<void> {
    await this.store.insert({ event, ...failure, failedAt: this.now().toISOString() });
  }
}
