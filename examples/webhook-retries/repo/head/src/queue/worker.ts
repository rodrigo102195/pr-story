import type { Config } from "../config/schema";
import type { DeadLetterQueue } from "../delivery/dead-letter";
import { deliver, type WebhookEvent } from "../delivery/deliver";
import type { HttpClient } from "../http/client";
import type { JobQueue } from "./job-queue";

/** Pulls webhook events from the queue and delivers them one at a time. */
export class DeliveryWorker {
  private running = false;
  private readonly shutdown = new AbortController();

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
      try {
        const result = await deliver(job.data, this.config.delivery, {
          http: this.http,
          deadLetters: this.deadLetters,
          signal: this.shutdown.signal,
        });
        await this.queue.complete(job.id, result.delivered);
      } catch (error) {
        if (!this.shutdown.signal.aborted) throw error;
        // Stopping mid-retry: hand the job back so another worker can deliver it.
        await this.queue.release(job.id);
      }
    }
  }

  stop(): void {
    this.running = false;
    this.shutdown.abort(new Error("worker stopping"));
  }
}
