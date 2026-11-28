import "server-only";
import { count, eq, sum } from "drizzle-orm";
import { db } from "@/db";
import { cameras, challans, violations } from "@/db/schema";

/** Aggregate, non-personal numbers for the public landing page. */
export async function getPublicStats() {
  const [[v], [c], [paid], camRows] = await Promise.all([
    db.select({ n: count() }).from(violations),
    db.select({ n: count() }).from(challans),
    db.select({ total: sum(challans.amount).mapWith(Number) }).from(challans).where(eq(challans.status, "PAID")),
    db.select({ status: cameras.status }).from(cameras),
  ]);
  return {
    violations: v.n,
    challans: c.n,
    collected: paid.total ?? 0,
    cameras: camRows.length,
    camerasActive: camRows.filter((r) => r.status === "ACTIVE").length,
  };
}
