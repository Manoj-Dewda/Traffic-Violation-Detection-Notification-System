import "server-only";
import { sql } from "drizzle-orm";
import type { Tx } from "@/db";
import { sequences } from "@/db/schema";

/**
 * Atomically increments and returns a named counter. Runs inside the caller's
 * transaction, so a rolled-back insert does not burn a number permanently.
 */
export async function nextSequence(tx: Tx, name: string): Promise<number> {
  const [row] = await tx
    .insert(sequences)
    .values({ name, value: 1 })
    .onConflictDoUpdate({ target: sequences.name, set: { value: sql`${sequences.value} + 1` } })
    .returning({ value: sequences.value });
  return row.value;
}

export function formatReference(prefix: string, year: number, n: number, width = 6): string {
  return `${prefix}-${year}-${String(n).padStart(width, "0")}`;
}
