import "server-only";
import { and, count, desc, eq, ilike, or, sql, sum, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  auditLogs,
  authorities,
  cameras,
  challans,
  challanStatus,
  notifications,
  users,
  vehicles,
  violations,
} from "@/db/schema";
import { normalizePlate } from "@/lib/plates";

export const REGISTRY_PAGE_SIZE = 20;
const page = z.coerce.number().int().min(1).max(10_000).default(1).catch(1);
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const like = (q: string) => `%${q.replace(/[%_\\]/g, "")}%`;

// --- Challans ----------------------------------------------------------------

export const challanFiltersSchema = z.object({
  status: z.enum([...challanStatus.enumValues, "OVERDUE"]).optional().catch(undefined),
  q: z.string().trim().max(32).optional().catch(undefined),
  page,
});
export type ChallanFilters = z.infer<typeof challanFiltersSchema>;

export function parseChallanFilters(p: Record<string, string | string[] | undefined>) {
  return challanFiltersSchema.parse({ status: first(p.status), q: first(p.q), page: first(p.page) });
}

export async function listChallans(f: ChallanFilters) {
  const conds: (SQL | undefined)[] = [];
  if (f.status === "OVERDUE") conds.push(and(eq(challans.status, "UNPAID"), sql`${challans.dueDate} < now()`));
  else if (f.status) conds.push(eq(challans.status, f.status));
  if (f.q) {
    conds.push(or(ilike(challans.challanNumber, like(f.q)), ilike(vehicles.plateNumber, like(normalizePlate(f.q)))));
  }
  const where = conds.length ? and(...conds) : undefined;

  const [rows, [{ total, amount }]] = await Promise.all([
    db
      .select({
        id: challans.id,
        challanNumber: challans.challanNumber,
        amount: challans.amount,
        status: challans.status,
        issuedAt: challans.issuedAt,
        dueDate: challans.dueDate,
        paidAt: challans.paidAt,
        plateNumber: vehicles.plateNumber,
        ownerName: vehicles.ownerName,
        violationId: violations.id,
        violationType: violations.type,
      })
      .from(challans)
      .innerJoin(vehicles, eq(challans.vehicleId, vehicles.id))
      .innerJoin(violations, eq(challans.violationId, violations.id))
      .where(where)
      .orderBy(desc(challans.issuedAt))
      .limit(REGISTRY_PAGE_SIZE)
      .offset((f.page - 1) * REGISTRY_PAGE_SIZE),
    db
      .select({ total: count(), amount: sum(challans.amount).mapWith(Number) })
      .from(challans)
      .innerJoin(vehicles, eq(challans.vehicleId, vehicles.id))
      .where(where),
  ]);
  return { rows, total, amount: amount ?? 0, pageCount: Math.max(1, Math.ceil(total / REGISTRY_PAGE_SIZE)) };
}

// --- Vehicles ----------------------------------------------------------------

export async function listVehicles(params: Record<string, string | string[] | undefined>) {
  const q = first(params.q)?.trim().slice(0, 60);
  const p = page.parse(first(params.page));
  const where = q
    ? or(ilike(vehicles.plateNumber, like(normalizePlate(q))), ilike(vehicles.ownerName, like(q)), ilike(vehicles.ownerPhone, like(q)))
    : undefined;

  const violationCount = db
    .select({ vehicleId: violations.vehicleId, n: count().as("n") })
    .from(violations)
    .groupBy(violations.vehicleId)
    .as("vc");
  const unpaid = db
    .select({ vehicleId: challans.vehicleId, amount: sum(challans.amount).as("amount") })
    .from(challans)
    .where(eq(challans.status, "UNPAID"))
    .groupBy(challans.vehicleId)
    .as("up");

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        vehicle: vehicles,
        violationCount: sql<number>`coalesce(${violationCount.n}, 0)::int`,
        unpaidAmount: sql<number>`coalesce(${unpaid.amount}, 0)::int`,
      })
      .from(vehicles)
      .leftJoin(violationCount, eq(violationCount.vehicleId, vehicles.id))
      .leftJoin(unpaid, eq(unpaid.vehicleId, vehicles.id))
      .where(where)
      .orderBy(desc(sql`coalesce(${violationCount.n}, 0)`), vehicles.plateNumber)
      .limit(REGISTRY_PAGE_SIZE)
      .offset((p - 1) * REGISTRY_PAGE_SIZE),
    db.select({ total: count() }).from(vehicles).where(where),
  ]);
  return { rows, total, page: p, q, pageCount: Math.max(1, Math.ceil(total / REGISTRY_PAGE_SIZE)) };
}

export async function getVehicle(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  return db.query.vehicles.findFirst({
    where: eq(vehicles.id, id),
    with: {
      violations: {
        orderBy: desc(violations.detectedAt),
        limit: 50,
        with: { camera: { columns: { locationName: true } }, challan: { columns: { challanNumber: true, status: true, amount: true } } },
      },
    },
  });
}

// --- Cameras -----------------------------------------------------------------

export async function listCameras() {
  const since = new Date(Date.now() - 7 * 86_400_000);
  return db
    .select({
      camera: cameras,
      authorityName: authorities.name,
      violations7d: sql<number>`count(${violations.id}) filter (where ${violations.detectedAt} >= ${since.toISOString()})::int`,
      total: count(violations.id),
    })
    .from(cameras)
    .leftJoin(authorities, eq(cameras.authorityId, authorities.id))
    .leftJoin(violations, eq(violations.cameraId, cameras.id))
    .groupBy(cameras.id, authorities.name)
    .orderBy(cameras.code);
}

export async function listAuthorities() {
  return db.select().from(authorities).orderBy(authorities.zone);
}

// --- Notifications, users, audit -------------------------------------------

export async function listNotifications(params: Record<string, string | string[] | undefined>) {
  const p = page.parse(first(params.page));
  const status = z.enum(["SENT", "FAILED", "SIMULATED"]).optional().catch(undefined).parse(first(params.status));
  const where = status ? eq(notifications.status, status) : undefined;
  const pageSize = 25;
  const [rows, [{ total }], stats] = await Promise.all([
    db.query.notifications.findMany({
      where,
      orderBy: desc(notifications.createdAt),
      limit: pageSize,
      offset: (p - 1) * pageSize,
      with: { challan: { columns: { challanNumber: true } } },
    }),
    db.select({ total: count() }).from(notifications).where(where),
    db.select({ status: notifications.status, n: count() }).from(notifications).groupBy(notifications.status),
  ]);
  return { rows, total, page: p, status, stats, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function listUsers() {
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      active: users.active,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(users.createdAt);
}

export async function listAuditLogs(limit = 50) {
  return db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(limit);
}

// --- Public challan portal ---------------------------------------------------

/**
 * Citizens look up challans with plate + last 4 digits of the registered phone.
 * The second factor stops anyone from enumerating other people's records.
 */
export async function lookupChallansForCitizen(plateNumber: string, phoneLast4: string) {
  const vehicle = await db.query.vehicles.findFirst({ where: eq(vehicles.plateNumber, plateNumber) });
  if (!vehicle || vehicle.ownerPhone.replace(/\D/g, "").slice(-4) !== phoneLast4) return null;
  const rows = await db.query.challans.findMany({
    where: eq(challans.vehicleId, vehicle.id),
    orderBy: desc(challans.issuedAt),
    with: { violation: { with: { camera: { columns: { locationName: true, name: true } } } } },
  });
  return { vehicle, challans: rows.filter((c) => c.status !== "CANCELLED") };
}

export async function getPublicChallan(challanNumber: string) {
  return db.query.challans.findFirst({
    where: eq(challans.challanNumber, challanNumber),
    with: {
      vehicle: { columns: { plateNumber: true, ownerName: true, vehicleClass: true, make: true, model: true, ownerPhone: true } },
      violation: {
        columns: { type: true, detectedAt: true, imageUrl: true, reference: true, confidence: true, metadata: true },
        with: { camera: { columns: { name: true, locationName: true, code: true } } },
      },
    },
  });
}
