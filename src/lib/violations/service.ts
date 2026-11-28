import "server-only";
import { and, count, eq, gte, lte, ne, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { cameras, challans, vehicles, violations, type Camera, type VehicleClass, type ViolationType } from "@/db/schema";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { formatReference, nextSequence } from "@/lib/sequence";
import { calculateFine } from "./catalog";
import { addDays, decideInitialStatus } from "./decision";

export interface IngestInput {
  plateNumber: string;
  type: ViolationType;
  confidence: number;
  detectedAt: Date;
  vehicleClass?: VehicleClass;
  metadata?: Record<string, unknown>;
  imageUrl?: string | null;
  /**
   * Demo simulator only: the schematic frame stands in for a photo so the
   * auto-confirm path can be demonstrated without a camera.
   */
  syntheticEvidence?: boolean;
}

export type IngestResult =
  | { kind: "duplicate"; id: string; reference: string }
  | {
      kind: "created";
      id: string;
      reference: string;
      status: "PENDING_REVIEW" | "CONFIRMED";
      challanId: string | null;
      challanNumber: string | null;
    };

const REPEAT_OFFENCE_LOOKBACK_DAYS = 365;

/** Finds a recent identical report (same plate, type and camera within the dedup window). */
export async function findDuplicate(input: IngestInput, cameraId: string, executor: Tx | typeof db = db) {
  const windowMs = env.DEDUP_WINDOW_MINUTES * 60_000;
  return executor.query.violations.findFirst({
    where: and(
      eq(violations.plateNumber, input.plateNumber),
      eq(violations.type, input.type),
      eq(violations.cameraId, cameraId),
      gte(violations.detectedAt, new Date(input.detectedAt.getTime() - windowMs)),
      lte(violations.detectedAt, new Date(input.detectedAt.getTime() + windowMs)),
    ),
    columns: { id: true, reference: true },
  });
}

/**
 * Records a detection reported by an edge camera. High-confidence detections
 * on registered vehicles are confirmed and a challan is issued in the same
 * transaction; everything else lands in the review queue.
 */
export async function ingestViolation(camera: Camera, input: IngestInput): Promise<IngestResult> {
  return db.transaction(async (tx): Promise<IngestResult> => {
    // Serialise concurrent reports of the same plate/type/camera so two edge
    // retries arriving together cannot both pass the duplicate check.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${camera.id}:${input.plateNumber}:${input.type}`}))`);

    const dup = await findDuplicate(input, camera.id, tx);
    if (dup) return { kind: "duplicate", id: dup.id, reference: dup.reference };

    const vehicle = await tx.query.vehicles.findFirst({ where: eq(vehicles.plateNumber, input.plateNumber) });
    const decision = decideInitialStatus({
      confidence: input.confidence,
      threshold: env.AUTO_CONFIRM_THRESHOLD,
      vehicleRegistered: Boolean(vehicle),
      cameraActive: camera.status === "ACTIVE",
      hasEvidence: Boolean(input.imageUrl) || Boolean(input.syntheticEvidence),
    });

    const year = input.detectedAt.getUTCFullYear();
    const reference = formatReference("VIO", year, await nextSequence(tx, `violation:${year}`));

    const [violation] = await tx
      .insert(violations)
      .values({
        reference,
        plateNumber: input.plateNumber,
        vehicleId: vehicle?.id ?? null,
        cameraId: camera.id,
        type: input.type,
        confidence: input.confidence,
        vehicleClass: input.vehicleClass ?? vehicle?.vehicleClass ?? null,
        detectedAt: input.detectedAt,
        imageUrl: input.imageUrl ?? null,
        metadata: { ...input.metadata, decisionReason: decision.reason },
        status: decision.status,
        autoConfirmed: decision.autoConfirmed,
        reviewedAt: decision.autoConfirmed ? new Date() : null,
      })
      .returning();

    await audit(
      {
        actorLabel: `camera:${camera.code}`,
        action: "violation.ingested",
        entityType: "violation",
        entityId: violation.id,
        details: { reference, type: input.type, confidence: input.confidence, decision: decision.reason },
      },
      tx,
    );

    let challan: { id: string; challanNumber: string } | null = null;
    if (decision.status === "CONFIRMED" && vehicle) {
      challan = await issueChallan(tx, violation.id, vehicle.id, input.type, vehicle.vehicleClass);
    }

    return {
      kind: "created" as const,
      id: violation.id,
      reference,
      status: decision.status as "PENDING_REVIEW" | "CONFIRMED",
      challanId: challan?.id ?? null,
      challanNumber: challan?.challanNumber ?? null,
    };
  });
}

export async function issueChallan(
  tx: Tx,
  violationId: string,
  vehicleId: string,
  type: ViolationType,
  vehicleClass: VehicleClass,
): Promise<{ id: string; challanNumber: string }> {
  const since = addDays(new Date(), -REPEAT_OFFENCE_LOOKBACK_DAYS);
  const [{ value: prior }] = await tx
    .select({ value: count() })
    .from(challans)
    .innerJoin(violations, eq(challans.violationId, violations.id))
    .where(
      and(
        eq(challans.vehicleId, vehicleId),
        eq(violations.type, type),
        ne(challans.status, "CANCELLED"),
        gte(challans.issuedAt, since),
      ),
    );

  const year = new Date().getUTCFullYear();
  const challanNumber = formatReference("UP-LKO", year, await nextSequence(tx, `challan:${year}`));
  const amount = calculateFine(type, { vehicleClass, priorOffences: prior });
  const issuedAt = new Date();

  const [row] = await tx
    .insert(challans)
    .values({
      challanNumber,
      violationId,
      vehicleId,
      amount,
      issuedAt,
      dueDate: addDays(issuedAt, env.CHALLAN_DUE_DAYS),
    })
    .returning({ id: challans.id, challanNumber: challans.challanNumber });

  await audit(
    {
      actorLabel: "system",
      action: "challan.issued",
      entityType: "challan",
      entityId: row.id,
      details: { challanNumber, amount, repeatOffence: prior > 0 },
    },
    tx,
  );
  return row;
}

export class ReviewError extends Error {}

/** Officer confirms a queued detection, optionally correcting the OCR plate. */
export async function confirmViolation(
  violationId: string,
  officer: { id: string; name: string },
  opts: { correctedPlate?: string; note?: string } = {},
) {
  return db.transaction(async (tx) => {
    const [violation] = await tx
      .select()
      .from(violations)
      .where(eq(violations.id, violationId))
      .for("update");
    if (!violation) throw new ReviewError("Violation not found");
    if (violation.status !== "PENDING_REVIEW") throw new ReviewError("Violation has already been reviewed");

    const plate = opts.correctedPlate ?? violation.plateNumber;
    const vehicle = await tx.query.vehicles.findFirst({ where: eq(vehicles.plateNumber, plate) });
    if (!vehicle) {
      throw new ReviewError(`No registered vehicle with plate ${plate}. Register it first or correct the plate.`);
    }

    await tx
      .update(violations)
      .set({
        status: "CONFIRMED",
        plateNumber: plate,
        vehicleId: vehicle.id,
        reviewedById: officer.id,
        reviewedAt: new Date(),
        reviewNote: opts.note || null,
      })
      .where(eq(violations.id, violationId));

    const challan = await issueChallan(tx, violationId, vehicle.id, violation.type, vehicle.vehicleClass);
    await audit(
      {
        actorId: officer.id,
        actorLabel: officer.name,
        action: "violation.confirmed",
        entityType: "violation",
        entityId: violationId,
        details: {
          reference: violation.reference,
          ...(plate !== violation.plateNumber ? { plateCorrectedFrom: violation.plateNumber, plateCorrectedTo: plate } : {}),
          challanNumber: challan.challanNumber,
        },
      },
      tx,
    );
    return challan;
  });
}

export async function rejectViolation(violationId: string, officer: { id: string; name: string }, note: string) {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(violations)
      .set({ status: "REJECTED", reviewedById: officer.id, reviewedAt: new Date(), reviewNote: note })
      .where(and(eq(violations.id, violationId), eq(violations.status, "PENDING_REVIEW")))
      .returning({ reference: violations.reference });
    if (updated.length === 0) throw new ReviewError("Violation not found or already reviewed");
    await audit(
      {
        actorId: officer.id,
        actorLabel: officer.name,
        action: "violation.rejected",
        entityType: "violation",
        entityId: violationId,
        details: { reference: updated[0].reference, note },
      },
      tx,
    );
  });
}

export function generatePaymentReference(): string {
  return `PAY${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

/** Marks a challan paid. Idempotent on already-paid challans. */
export async function markChallanPaid(
  challanId: string,
  actor: { id?: string; label: string },
  paymentReference = generatePaymentReference(),
) {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(challans)
      .set({ status: "PAID", paidAt: new Date(), paymentReference })
      .where(and(eq(challans.id, challanId), eq(challans.status, "UNPAID")))
      .returning({ id: challans.id, challanNumber: challans.challanNumber, amount: challans.amount });
    if (updated.length === 0) return null;
    await audit(
      {
        actorId: actor.id ?? null,
        actorLabel: actor.label,
        action: "challan.paid",
        entityType: "challan",
        entityId: challanId,
        details: { challanNumber: updated[0].challanNumber, amount: updated[0].amount, paymentReference },
      },
      tx,
    );
    return { ...updated[0], paymentReference };
  });
}

export async function cancelChallan(challanId: string, officer: { id: string; name: string }, reason: string) {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(challans)
      .set({ status: "CANCELLED" })
      .where(and(eq(challans.id, challanId), eq(challans.status, "UNPAID")))
      .returning({ challanNumber: challans.challanNumber });
    if (updated.length === 0) throw new ReviewError("Only unpaid challans can be cancelled");
    await audit(
      {
        actorId: officer.id,
        actorLabel: officer.name,
        action: "challan.cancelled",
        entityType: "challan",
        entityId: challanId,
        details: { challanNumber: updated[0].challanNumber, reason },
      },
      tx,
    );
  });
}

export async function touchCamera(cameraId: string, heartbeat?: Record<string, unknown>) {
  await db
    .update(cameras)
    .set({ lastSeenAt: new Date(), ...(heartbeat ? { lastHeartbeat: heartbeat } : {}) })
    .where(eq(cameras.id, cameraId));
}
