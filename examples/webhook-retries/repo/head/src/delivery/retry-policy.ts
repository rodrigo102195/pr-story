import type { RetryConfig } from "../config/schema";

export type AttemptOutcome =
  | { kind: "response"; status: number; retryAfter: string | null }
  | { kind: "network-error"; error: Error };

export type RetryDecision =
  | { retry: false; reason: string }
  | { retry: true; delayMs: number; reason: string };

/**
 * Full-jitter exponential backoff: a random delay between 0 and min(maxDelayMs, baseDelayMs * 2^(attempt - 1)).
 * Jitter spreads retries from many workers so a recovering receiver is not hit by synchronized bursts.
 */
export function backoffDelay(attempt: number, config: RetryConfig, random: () => number = Math.random): number {
  const exponential = config.baseDelayMs * 2 ** (attempt - 1);
  const ceiling = Math.min(config.maxDelayMs, exponential);
  return Math.floor(random() * ceiling);
}

/** Parses a Retry-After header given in seconds or as an HTTP date. Returns milliseconds, or null. */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - now);
}

export function decideRetry(
  outcome: AttemptOutcome,
  attempt: number,
  config: RetryConfig,
  random: () => number = Math.random,
): RetryDecision {
  if (attempt >= config.maxAttempts) {
    return { retry: false, reason: `gave up after ${attempt} attempts` };
  }
  if (outcome.kind === "network-error") {
    return { retry: true, delayMs: backoffDelay(attempt, config, random), reason: outcome.error.message };
  }
  if (!config.retryOnStatus.includes(outcome.status)) {
    return { retry: false, reason: `status ${outcome.status} is not retryable` };
  }
  const requested = parseRetryAfter(outcome.retryAfter);
  const delayMs = requested === null ? backoffDelay(attempt, config, random) : Math.min(requested, config.maxDelayMs);
  return { retry: true, delayMs, reason: `status ${outcome.status}` };
}
