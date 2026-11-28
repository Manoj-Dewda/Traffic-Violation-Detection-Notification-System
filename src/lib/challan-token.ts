import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/**
 * Challan numbers are sequential, so they must not be enough on their own to
 * open a challan (which shows the owner's evidence photo). Public links carry
 * a short HMAC of the challan number instead.
 */
export function challanAccessToken(challanNumber: string): string {
  return createHmac("sha256", env.CHALLAN_LINK_SECRET ?? env.SESSION_SECRET).update(`challan:${challanNumber}`).digest("base64url").slice(0, 16);
}

export function verifyChallanAccessToken(challanNumber: string, token: string | undefined | null): boolean {
  if (!token) return false;
  const expected = Buffer.from(challanAccessToken(challanNumber));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function publicChallanPath(challanNumber: string): string {
  return `/challan/${encodeURIComponent(challanNumber)}?t=${challanAccessToken(challanNumber)}`;
}
