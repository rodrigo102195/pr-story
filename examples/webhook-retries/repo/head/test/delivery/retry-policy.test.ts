import { describe, expect, it } from "vitest";
import { RetryConfigSchema } from "../../src/config/schema";
import { backoffDelay, decideRetry, parseRetryAfter } from "../../src/delivery/retry-policy";

const config = RetryConfigSchema.parse({ maxAttempts: 4, baseDelayMs: 100, maxDelayMs: 1_000 });

describe("backoffDelay", () => {
  it("grows exponentially and never exceeds the cap", () => {
    const highest = () => 0.999;
    expect(backoffDelay(1, config, highest)).toBe(99);
    expect(backoffDelay(3, config, highest)).toBe(399);
    expect(backoffDelay(10, config, highest)).toBe(999);
  });

  it("can return zero with full jitter", () => {
    expect(backoffDelay(2, config, () => 0)).toBe(0);
  });
});

describe("parseRetryAfter", () => {
  it("reads seconds and HTTP dates", () => {
    expect(parseRetryAfter("3")).toBe(3000);
    expect(parseRetryAfter("Wed, 21 Oct 2026 07:28:05 GMT", Date.parse("Wed, 21 Oct 2026 07:28:00 GMT"))).toBe(5000);
    expect(parseRetryAfter("soon")).toBeNull();
  });
});

describe("decideRetry", () => {
  it("honours Retry-After, capped at maxDelayMs", () => {
    const decision = decideRetry({ kind: "response", status: 429, retryAfter: "120" }, 1, config);
    expect(decision).toEqual({ retry: true, delayMs: 1_000, reason: "status 429" });
  });

  it("does not retry client errors", () => {
    expect(decideRetry({ kind: "response", status: 404, retryAfter: null }, 1, config).retry).toBe(false);
  });

  it("stops at maxAttempts", () => {
    const decision = decideRetry({ kind: "network-error", error: new Error("ECONNRESET") }, 4, config);
    expect(decision).toEqual({ retry: false, reason: "gave up after 4 attempts" });
  });
});
