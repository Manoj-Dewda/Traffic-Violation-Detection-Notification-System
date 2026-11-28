import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";
import type { RateLimitResult } from "./rate-limit";

/**
 * Postgres-backed fixed-window limiter. Unlike the in-memory limiter, the count
 * is shared by every serverless instance, so it holds up against attackers
 * spreading requests across regions/instances. Used for security-sensitive
 * paths (login lockout, citizen lookups); the hot ingest path stays in memory.
 */
export async function consumeLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const windowSql = sql`now() + ${`${Math.ceil(windowMs / 1000)} seconds`}::interval`;
  const [row] = await db
    .insert(rateLimits)
    .values({ key, count: 1, resetAt: sql`${windowSql}` })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.resetAt} <= now() then 1 else ${rateLimits.count} + 1 end`,
        resetAt: sql`case when ${rateLimits.resetAt} <= now() then ${windowSql} else ${rateLimits.resetAt} end`,
      },
    })
    .returning({ count: rateLimits.count, resetAt: rateLimits.resetAt });
  return toResult(row.count, row.resetAt, limit, true);
}

/** Reads a bucket without consuming from it. */
export async function peekLimit(key: string, limit: number): Promise<RateLimitResult> {
  const row = await db.query.rateLimits.findFirst({ where: eq(rateLimits.key, key) });
  if (!row || row.resetAt.getTime() <= Date.now()) return { ok: true, remaining: limit, retryAfterSeconds: 0 };
  return toResult(row.count, row.resetAt, limit, false);
}

export async function clearLimit(key: string): Promise<void> {
  await db.delete(rateLimits).where(eq(rateLimits.key, key));
}

function toResult(count: number, resetAt: Date, limit: number, consumed: boolean): RateLimitResult {
  const ok = consumed ? count <= limit : count < limit;
  return {
    ok,
    remaining: Math.max(0, limit - count),
    retryAfterSeconds: ok ? 0 : Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000)),
  };
}
