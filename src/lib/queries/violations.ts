import "server-only";
import { and, asc, count, desc, eq, gte, ilike, lte, ne, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { cameras, notifications, violations, violationStatus, violationType } from "@/db/schema";

export const PAGE_SIZE = 20;

export const violationFiltersSchema = z.object({
  status: z.enum(violationStatus.enumValues).optional().catch(undefined),
  type: z.enum(violationType.enumValues).optional().catch(undefined),
  camera: z.uuid().optional().catch(undefined),
  q: z.string().trim().max(32).optional().catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
});
export type ViolationFilters = z.infer<typeof violationFiltersSchema>;

export function parseViolationFilters(params: Record<string, string | string[] | undefined>): ViolationFilters {
  const flat = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v || undefined]));
  return violationFiltersSchema.parse(flat);
}

function whereFor(f: ViolationFilters): SQL | undefined {
  const conds: (SQL | undefined)[] = [];
  if (f.status) conds.push(eq(violations.status, f.status));
  if (f.type) conds.push(eq(violations.type, f.type));
  if (f.camera) conds.push(eq(violations.cameraId, f.camera));
  if (f.q) {
    const q = `%${f.q.replace(/[%_\\]/g, "").toUpperCase().replace(/\s+/g, "")}%`;
    conds.push(or(ilike(violations.plateNumber, q), ilike(violations.reference, `%${f.q.replace(/[%_\\]/g, "")}%`)));
  }
  if (f.from) conds.push(gte(violations.detectedAt, new Date(`${f.from}T00:00:00+05:30`)));
  if (f.to) conds.push(lte(violations.detectedAt, new Date(`${f.to}T23:59:59.999+05:30`)));
  return conds.length ? and(...conds) : undefined;
}

export async function listViolations(f: ViolationFilters, pageSize = PAGE_SIZE) {
  const where = whereFor(f);
  const [rows, [{ total }]] = await Promise.all([
    db.query.violations.findMany({
      where,
      orderBy: desc(violations.detectedAt),
      limit: pageSize,
      offset: (f.page - 1) * pageSize,
      with: {
        camera: { columns: { code: true, locationName: true } },
        challan: { columns: { challanNumber: true, status: true, amount: true } },
      },
    }),
    db.select({ total: count() }).from(violations).where(where),
  ]);
  return { rows, total, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Unpaginated rows for CSV export (capped). */
export async function exportViolations(f: ViolationFilters, cap = 10_000) {
  return db.query.violations.findMany({
    where: whereFor(f),
    orderBy: desc(violations.detectedAt),
    limit: cap,
    with: {
      camera: { columns: { code: true, locationName: true } },
      challan: { columns: { challanNumber: true, status: true, amount: true } },
    },
  });
}

export async function getViolation(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  return db.query.violations.findFirst({
    where: eq(violations.id, id),
    with: {
      camera: { with: { authority: true } },
      vehicle: true,
      reviewedBy: { columns: { name: true } },
      challan: true,
      notifications: { orderBy: desc(notifications.createdAt) },
    },
  });
}

export async function getVehicleHistoryCount(plateNumber: string) {
  const [row] = await db.select({ n: count() }).from(violations).where(eq(violations.plateNumber, plateNumber));
  return row.n;
}

export async function listCameraOptions() {
  return db.select({ id: cameras.id, code: cameras.code, name: cameras.name }).from(cameras).orderBy(cameras.code);
}

/** Oldest-first next item in the review queue, for "Next in queue" navigation. */
export async function getNextPendingId(excludeId: string) {
  const [row] = await db
    .select({ id: violations.id })
    .from(violations)
    .where(and(eq(violations.status, "PENDING_REVIEW"), ne(violations.id, excludeId)))
    .orderBy(asc(violations.detectedAt))
    .limit(1);
  return row?.id ?? null;
}
