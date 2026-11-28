import { timingSafeEqual } from "node:crypto";
import { and, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { challans } from "@/db/schema";
import { jsonError } from "@/lib/api";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { notifyChallan } from "@/lib/notifications/dispatch";
import { addDays } from "@/lib/violations/decision";

export const maxDuration = 60;
const BATCH = 50;
const CONCURRENCY = 10;

function authorized(header: string | null): boolean {
  if (!env.CRON_SECRET || !header) return false;
  const expected = Buffer.from(`Bearer ${env.CRON_SECRET}`);
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/**
 * Daily Vercel Cron job (see vercel.json): sends a payment reminder for every
 * overdue unpaid challan, at most once a week per challan. Sends run in small
 * parallel groups to stay well inside the function time limit, and a challan
 * is only marked as reminded when the owner was actually reached, so failed
 * sends are retried on the next run.
 */
export async function GET(request: Request) {
  if (!authorized(request.headers.get("authorization"))) return jsonError(401, "Unauthorized");

  const now = new Date();
  const due = await db
    .select({ id: challans.id })
    .from(challans)
    .where(
      and(
        eq(challans.status, "UNPAID"),
        lt(challans.dueDate, now),
        or(isNull(challans.lastReminderAt), lt(challans.lastReminderAt, addDays(now, -7))),
      ),
    )
    .limit(BATCH);

  const reached: string[] = [];
  for (let i = 0; i < due.length; i += CONCURRENCY) {
    const group = due.slice(i, i + CONCURRENCY);
    const results = await Promise.all(group.map(({ id }) => notifyChallan(id, "REMINDER")));
    group.forEach(({ id }, idx) => results[idx] && reached.push(id));
  }
  if (reached.length) {
    await db.update(challans).set({ lastReminderAt: now }).where(inArray(challans.id, reached));
  }

  logger.info("cron.challan_reminders", { due: due.length, reached: reached.length });
  return NextResponse.json({ ok: true, due: due.length, remindersSent: reached.length });
}
