import { createHash, randomBytes } from "node:crypto";

const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
export const API_KEY_PREFIX = "tvds_live_";

/** Generates a camera API key such as `tvds_live_8fK2...` (32 random base62 chars). */
export function generateApiKey(): string {
  let out = "";
  while (out.length < 32) {
    for (const b of randomBytes(48)) {
      // Rejection sampling keeps every character equally likely (248 = 62 * 4).
      if (b < 248 && out.length < 32) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return API_KEY_PREFIX + out;
}

/** Keys are high-entropy, so a fast hash is enough (unlike passwords). */
export function hashApiKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export function apiKeyDisplayPrefix(key: string): string {
  return key.slice(0, API_KEY_PREFIX.length + 4);
}

export function extractBearerToken(header: string | null): string | null {
  if (!header) return null;
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}
