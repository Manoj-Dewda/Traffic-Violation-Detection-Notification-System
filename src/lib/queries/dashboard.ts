import "server-only";
import { and, count, desc, eq, gte, lt, sql, sum } from "drizzle-orm";
import { db } from "@/db";
import { cameras, challans, violations } from "@/db/schema";

const TZ = "Asia/Kolkata";
const istDay = sql`date_trunc('day', ${violations.detectedAt} at time zone ${sql.raw(`'${TZ}'`)})`;

function startOfIstDay(offsetDays = 0): Date {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 3_600_000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 5.5 * 3_600_000 + offsetDays * 86_400_000);
}

export async function getOverviewStats() {
  const today = startOfIstDay();
  const yesterday = startOfIstDay(-1);
  const thirtyDaysAgo = startOfIstDay(-30);
  const sixtyDaysAgo = startOfIstDay(-60);

  const [[todayRow], [yesterdayRow], [pendingRow], [revenue30], [revenuePrev30], [outstanding], [overdue], [auto]] =
    await Promise.all([
      db.select({ n: count() }).from(violations).where(gte(violations.detectedAt, today)),
      db
        .select({ n: count() })
        .from(violations)
        .where(and(gte(violations.detectedAt, yesterday), lt(violations.detectedAt, today))),
      db.select({ n: count() }).from(violations).where(eq(violations.status, "PENDING_REVIEW")),
      db
        .select({ total: sum(challans.amount).mapWith(Number) })
        .from(challans)
        .where(and(eq(challans.status, "PAID"), gte(challans.paidAt, thirtyDaysAgo))),
      db
        .select({ total: sum(challans.amount).mapWith(Number) })
        .from(challans)
        .where(and(eq(challans.status, "PAID"), gte(challans.paidAt, sixtyDaysAgo), lt(challans.paidAt, thirtyDaysAgo))),
      db
        .select({ total: sum(challans.amount).mapWith(Number), n: count() })
        .from(challans)
        .where(eq(challans.status, "UNPAID")),
      db
        .select({ n: count() })
        .from(challans)
        .where(and(eq(challans.status, "UNPAID"), lt(challans.dueDate, new Date()))),
      db
        .select({
          auto: sql<number>`count(*) filter (where ${violations.autoConfirmed})::int`,
          total: sql<number>`count(*) filter (where ${violations.status} <> 'PENDING_REVIEW')::int`,
        })
        .from(violations)
        .where(gte(violations.detectedAt, thirtyDaysAgo)),
    ]);

  return {
    violationsToday: todayRow.n,
    violationsYesterday: yesterdayRow.n,
    pendingReview: pendingRow.n,
    revenue30d: revenue30.total ?? 0,
    revenuePrev30d: revenuePrev30.total ?? 0,
    outstandingAmount: outstanding.total ?? 0,
    unpaidCount: outstanding.n,
    overdueCount: overdue.n,
    autoConfirmRate: auto.total ? auto.auto / auto.total : 0,
  };
}

export async function getDailyTrend(days = 30) {
  const since = startOfIstDay(-(days - 1));
  const rows = await db
    .select({
      day: sql<string>`to_char(${istDay}, 'YYYY-MM-DD')`,
      total: count(),
      confirmed: sql<number>`count(*) filter (where ${violations.status} = 'CONFIRMED')::int`,
      rejected: sql<number>`count(*) filter (where ${violations.status} = 'REJECTED')::int`,
    })
    .from(violations)
    .where(gte(violations.detectedAt, since))
    .groupBy(istDay)
    .orderBy(istDay);

  // Fill gaps so the chart has a point for every day.
  const byDay = new Map(rows.map((r) => [r.day, r]));
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(since.getTime() + i * 86_400_000 + 5.5 * 3_600_000);
    const key = d.toISOString().slice(0, 10);
    const r = byDay.get(key);
    return { day: key, total: r?.total ?? 0, confirmed: r?.confirmed ?? 0, rejected: r?.rejected ?? 0 };
  });
}

export async function getViolationsByType(days = 30) {
  return db
    .select({ type: violations.type, count: count() })
    .from(violations)
    .where(gte(violations.detectedAt, startOfIstDay(-days)))
    .groupBy(violations.type)
    .orderBy(desc(count()));
}

export async function getHotspots(days = 30) {
  return db
    .select({
      cameraId: cameras.id,
      code: cameras.code,
      name: cameras.name,
      location: cameras.locationName,
      count: count(violations.id),
    })
    .from(cameras)
    .leftJoin(violations, and(eq(violations.cameraId, cameras.id), gte(violations.detectedAt, startOfIstDay(-days))))
    .groupBy(cameras.id)
    .orderBy(desc(count(violations.id)));
}

export async function getHourlyDistribution(days = 30) {
  const hour = sql<number>`extract(hour from ${violations.detectedAt} at time zone ${sql.raw(`'${TZ}'`)})::int`;
  const rows = await db
    .select({ hour, count: count() })
    .from(violations)
    .where(gte(violations.detectedAt, startOfIstDay(-days)))
    .groupBy(hour);
  const map = new Map(rows.map((r) => [r.hour, r.count]));
  return Array.from({ length: 24 }, (_, h) => ({ hour: h, count: map.get(h) ?? 0 }));
}

export async function getRecentViolations(limit = 8) {
  return db.query.violations.findMany({
    orderBy: desc(violations.detectedAt),
    limit,
    with: { camera: { columns: { name: true, locationName: true, code: true } } },
  });
}

export async function getCameraHealth() {
  return db.query.cameras.findMany({
    orderBy: cameras.code,
    columns: { id: true, code: true, name: true, locationName: true, status: true, lastSeenAt: true },
  });
}

export async function getPendingCount() {
  const [row] = await db.select({ n: count() }).from(violations).where(eq(violations.status, "PENDING_REVIEW"));
  return row.n;
}
