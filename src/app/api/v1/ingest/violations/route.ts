import { randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { authenticateCamera, jsonError, validationError } from "@/lib/api";
import { logger } from "@/lib/logger";
import { notifyChallan } from "@/lib/notifications/dispatch";
import { rateLimit } from "@/lib/rate-limit";
import { deleteEvidence, EvidenceError, storeEvidence } from "@/lib/storage";
import { ingestSchema } from "@/lib/validation";
import { findDuplicate, ingestViolation, touchCamera } from "@/lib/violations/service";

export const maxDuration = 30;

/**
 * Edge detectors report violations here.
 *
 *   POST /api/v1/ingest/violations
 *   Authorization: Bearer <camera API key>
 *   Content-Type: multipart/form-data
 *
 * Returns 201 for a new violation and 200 with `duplicate: true` when the same
 * plate/type/camera was already reported inside the dedup window, so edge
 * retries are idempotent.
 */
export async function POST(request: Request) {
  const camera = await authenticateCamera(request);
  if (!camera) return jsonError(401, "Invalid or missing camera API key");

  const limit = rateLimit(`ingest:${camera.id}`, 120, 60_000);
  if (!limit.ok) {
    return jsonError(429, "Rate limit exceeded", undefined, { "Retry-After": String(limit.retryAfterSeconds) });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError(400, "Expected multipart/form-data body");
  }

  const fields: Record<string, unknown> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") fields[k] = v;
  const parsed = ingestSchema.safeParse(fields);
  if (!parsed.success) return validationError(parsed.error);
  const data = parsed.data;
  const input = {
    plateNumber: data.plate_number,
    type: data.violation_type,
    confidence: data.confidence,
    detectedAt: data.detected_at,
    vehicleClass: data.vehicle_class,
    metadata: data.metadata,
  };

  // Cheap pre-check so edge retries don't upload evidence we'd throw away.
  // The authoritative, race-safe check runs again inside the ingest transaction.
  const earlyDup = await findDuplicate(input, camera.id);
  if (earlyDup) {
    after(() => touchCamera(camera.id));
    return NextResponse.json({ duplicate: true, id: earlyDup.id, reference: earlyDup.reference });
  }

  let imageUrl: string | null = null;
  const image = form.get("image");
  if (image instanceof File && image.size > 0) {
    try {
      imageUrl = await storeEvidence(image, `${camera.code}-${Date.now()}-${randomUUID().slice(0, 8)}`);
    } catch (err) {
      if (err instanceof EvidenceError) return jsonError(422, err.message);
      logger.error("evidence.store_failed", { camera: camera.code, error: String(err) });
    }
  }

  let result;
  try {
    result = await ingestViolation(camera, { ...input, imageUrl });
  } catch (err) {
    if (imageUrl) await deleteEvidence(imageUrl);
    throw err;
  }

  after(() => touchCamera(camera.id));

  if (result.kind === "duplicate") {
    if (imageUrl) after(() => deleteEvidence(imageUrl));
    return NextResponse.json({ duplicate: true, id: result.id, reference: result.reference });
  }

  if (result.challanId) {
    const challanId = result.challanId;
    after(() => notifyChallan(challanId, "ISSUED"));
  }
  logger.info("violation.ingested", { camera: camera.code, reference: result.reference, status: result.status });

  return NextResponse.json(
    { id: result.id, reference: result.reference, status: result.status, challanNumber: result.challanNumber },
    { status: 201 },
  );
}
