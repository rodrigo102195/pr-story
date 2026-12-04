import type { DeliveryConfig } from "../config/schema";
import type { HttpClient } from "../http/client";
import type { DeadLetterQueue } from "./dead-letter";
import { decideRetry, type AttemptOutcome } from "./retry-policy";

export interface WebhookEvent {
  id: string;
  url: string;
  payload: unknown;
}

export interface DeliveryResult {
  delivered: boolean;
  status: number | null;
  attempts: number;
}

export interface DeliveryDeps {
  http: HttpClient;
  deadLetters: DeadLetterQueue;
  /** Injected in tests; defaults to a timer that rejects when the signal aborts. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
  /** Aborts the in-flight request and any pending wait (worker shutdown). */
  signal?: AbortSignal;
}

export async function deliver(event: WebhookEvent, config: DeliveryConfig, deps: DeliveryDeps): Promise<DeliveryResult> {
  const sleep = deps.sleep ?? abortableSleep;
  const body = JSON.stringify(event.payload);
  let attempt = 0;
  let lastStatus: number | null = null;

  for (;;) {
    attempt++;
    let outcome: AttemptOutcome;
    try {
      const response = await deps.http.post(event.url, body, {
        headers: {
          "content-type": "application/json",
          "user-agent": config.userAgent,
          "x-hookshot-event": event.id,
          "x-hookshot-attempt": String(attempt),
        },
        timeoutMs: config.timeoutMs,
        signal: deps.signal,
      });
      if (response.status >= 200 && response.status < 300) {
        return { delivered: true, status: response.status, attempts: attempt };
      }
      lastStatus = response.status;
      outcome = { kind: "response", status: response.status, retryAfter: response.headers["retry-after"] ?? null };
    } catch (error) {
      if (deps.signal?.aborted) throw error;
      outcome = { kind: "network-error", error: error as Error };
    }

    const decision = decideRetry(outcome, attempt, config.retry, deps.random);
    if (!decision.retry) {
      await deps.deadLetters.push(event, { reason: decision.reason, attempts: attempt, lastStatus });
      return { delivered: false, status: lastStatus, attempts: attempt };
    }
    await sleep(decision.delayMs, deps.signal);
  }
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}
