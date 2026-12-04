import { describe, expect, it, vi } from "vitest";
import { ConfigSchema } from "../../src/config/schema";
import { deliver } from "../../src/delivery/deliver";

const config = ConfigSchema.parse({}).delivery;
const event = { id: "evt_1", url: "https://receiver.test/hook", payload: { ok: true } };

type Scripted = { status: number; headers?: Record<string, string> } | Error;

function setup(responses: Scripted[]) {
  const http = {
    post: vi.fn(async () => {
      const next = responses.shift();
      if (!next) throw new Error("no more responses");
      if (next instanceof Error) throw next;
      return { status: next.status, headers: next.headers ?? {} };
    }),
  };
  const deadLetters = { push: vi.fn(async () => {}) } as any;
  const sleep = vi.fn(async () => {});
  return { http, deadLetters, sleep, random: () => 0.5 };
}

describe("deliver", () => {
  it("returns delivered for 2xx responses", async () => {
    const deps = setup([{ status: 204 }]);
    const result = await deliver(event, config, deps);
    expect(result).toEqual({ delivered: true, status: 204, attempts: 1 });
  });

  it("retries transient failures, then succeeds", async () => {
    const deps = setup([{ status: 503 }, new Error("ECONNRESET"), { status: 200 }]);
    const result = await deliver(event, config, deps);
    expect(result).toEqual({ delivered: true, status: 200, attempts: 3 });
    expect(deps.sleep).toHaveBeenCalledTimes(2);
  });

  it("waits for Retry-After before the next attempt", async () => {
    const deps = setup([{ status: 429, headers: { "retry-after": "2" } }, { status: 200 }]);
    await deliver(event, config, deps);
    expect(deps.sleep).toHaveBeenCalledWith(2000, undefined);
  });

  it("dead-letters after the last attempt with the failure details", async () => {
    const deps = setup(Array.from({ length: 5 }, () => ({ status: 500 })));
    const result = await deliver(event, config, deps);
    expect(result).toEqual({ delivered: false, status: 500, attempts: 5 });
    expect(deps.deadLetters.push).toHaveBeenCalledWith(event, {
      reason: "gave up after 5 attempts",
      attempts: 5,
      lastStatus: 500,
    });
  });

  it("does not retry statuses outside retryOnStatus", async () => {
    const deps = setup([{ status: 410 }]);
    const result = await deliver(event, config, deps);
    expect(result.attempts).toBe(1);
    expect(deps.sleep).not.toHaveBeenCalled();
  });
});
