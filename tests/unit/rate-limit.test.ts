import { describe, expect, it } from "vitest";
import { clientIp, rateLimit } from "@/lib/rate-limit";

describe("rateLimit", () => {
  it("allows up to the limit within a window, then blocks", () => {
    const t = 1_000_000;
    const key = `test-${Math.random()}`;
    for (let i = 0; i < 3; i++) expect(rateLimit(key, 3, 60_000, t).ok).toBe(true);
    const blocked = rateLimit(key, 3, 60_000, t + 1000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(59);
  });

  it("resets after the window", () => {
    const key = `test-${Math.random()}`;
    rateLimit(key, 1, 1000, 0);
    expect(rateLimit(key, 1, 1000, 500).ok).toBe(false);
    expect(rateLimit(key, 1, 1000, 1001).ok).toBe(true);
  });
});

describe("clientIp", () => {
  it("uses the first x-forwarded-for hop", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" }))).toBe("1.2.3.4");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});

describe("isRateLimited / resetRateLimit", () => {
  it("peeks without consuming and can be reset", async () => {
    const { isRateLimited, resetRateLimit } = await import("@/lib/rate-limit");
    const key = `peek-${Math.random()}`;
    expect(isRateLimited(key, 2).ok).toBe(true);
    rateLimit(key, 2, 60_000);
    rateLimit(key, 2, 60_000);
    expect(isRateLimited(key, 2).ok).toBe(false);
    resetRateLimit(key);
    expect(isRateLimited(key, 2).ok).toBe(true);
  });
});
