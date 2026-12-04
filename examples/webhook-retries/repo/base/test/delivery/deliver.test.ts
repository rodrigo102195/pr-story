import { describe, expect, it, vi } from "vitest";
import { ConfigSchema } from "../../src/config/schema";
import { deliver } from "../../src/delivery/deliver";

const config = ConfigSchema.parse({}).delivery;
const event = { id: "evt_1", url: "https://receiver.test/hook", payload: { ok: true } };

function fakeDeadLetters() {
  return { push: vi.fn(async () => {}) } as any;
}

describe("deliver", () => {
  it("returns delivered for 2xx responses", async () => {
    const http = { post: vi.fn(async () => ({ status: 204, headers: {} })) };
    const result = await deliver(event, config, http, fakeDeadLetters());
    expect(result).toEqual({ delivered: true, status: 204 });
  });

  it("dead-letters failed deliveries", async () => {
    const deadLetters = fakeDeadLetters();
    const http = { post: vi.fn(async () => ({ status: 500, headers: {} })) };
    const result = await deliver(event, config, http, deadLetters);
    expect(result.delivered).toBe(false);
    expect(deadLetters.push).toHaveBeenCalledWith(event, "status 500");
  });
});
