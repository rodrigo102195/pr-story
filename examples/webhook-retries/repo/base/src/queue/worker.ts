import type { Config } from "../config/schema";
import type { DeadLetterQueue } from "../delivery/dead-letter";
import { deliver, type WebhookEvent } from "../delivery/deliver";
import type { HttpClient } from "../http/client";
import type { JobQueue } from "./job-queue";

/** Pulls webhook events from the queue and delivers them one at a time. */
export class DeliveryWorker {
  private running = false;

  constructor(
    private readonly queue: JobQueue<WebhookEvent>,
    private readonly config: Config,
    private readonly http: HttpClient,
    private readonly deadLetters: DeadLetterQueue,
  ) {}

  async start(): Promise<void> {
    this.running = true;
    while (this.running) {
      const job = await this.queue.next();
      if (!job) continue;
      const result = await deliver(job.data, this.config.delivery, this.http, this.deadLetters);
      await this.queue.complete(job.id, result.delivered);
    }
  }

  stop(): void {
    this.running = false;
  }
}
