import { describe, expect, it } from "vitest";
import { API_KEY_PREFIX, apiKeyDisplayPrefix, extractBearerToken, generateApiKey, hashApiKey } from "@/lib/api-keys";

describe("camera API keys", () => {
  it("generates prefixed, high-entropy, unique keys", () => {
    const keys = new Set(Array.from({ length: 200 }, generateApiKey));
    expect(keys.size).toBe(200);
    for (const k of keys) expect(k).toMatch(new RegExp(`^${API_KEY_PREFIX}[A-Za-z0-9]{32}$`));
  });

  it("hashes deterministically to hex SHA-256", () => {
    expect(hashApiKey("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("exposes only a short display prefix", () => {
    expect(apiKeyDisplayPrefix("tvds_live_ABCDEFGHIJ")).toBe("tvds_live_ABCD");
  });

  it("parses Bearer tokens", () => {
    expect(extractBearerToken("Bearer tvds_live_x")).toBe("tvds_live_x");
    expect(extractBearerToken("bearer   tok")).toBe("tok");
    expect(extractBearerToken("Basic abc")).toBeNull();
    expect(extractBearerToken(null)).toBeNull();
  });
});
