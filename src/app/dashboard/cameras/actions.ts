"use server";

import { eq, sql } from "drizzle-orm";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { cameras, cameraStatus, vehicles, type ViolationType } from "@/db/schema";
import { apiKeyDisplayPrefix, generateApiKey, hashApiKey } from "@/lib/api-keys";
import { audit } from "@/lib/audit";
import { features } from "@/lib/env";
import { requireAdmin, requireUser } from "@/lib/auth/dal";
import { notifyChallan } from "@/lib/notifications/dispatch";
import { ingestViolation, touchCamera } from "@/lib/violations/service";
import { cameraFormSchema } from "@/lib/validation";

export interface CameraKeyState {
  error?: string;
  fieldErrors?: Record<string, string>;
  /** Raw API key: returned exactly once and never stored. */
  apiKey?: string;
  cameraCode?: string;
}

export async function createCameraAction(_prev: CameraKeyState, formData: FormData): Promise<CameraKeyState> {
  const admin = await requireAdmin();
  const parsed = cameraFormSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
    return { fieldErrors };
  }
  const exists = await db.query.cameras.findFirst({ where: eq(cameras.code, parsed.data.code), columns: { id: true } });
  if (exists) return { fieldErrors: { code: "Camera code already in use" } };

  const apiKey = generateApiKey();
  const [camera] = await db
    .insert(cameras)
    .values({ ...parsed.data, apiKeyHash: hashApiKey(apiKey), apiKeyPrefix: apiKeyDisplayPrefix(apiKey) })
    .returning({ id: cameras.id, code: cameras.code });
  await audit({ actorId: admin.id, actorLabel: admin.name, action: "camera.created", entityType: "camera", entityId: camera.id, details: { code: camera.code } });
  revalidatePath("/dashboard/cameras");
  return { apiKey, cameraCode: camera.code };
}

export async function rotateKeyAction(_prev: CameraKeyState, formData: FormData): Promise<CameraKeyState> {
  const admin = await requireAdmin();
  const id = z.uuid().safeParse(formData.get("cameraId"));
  if (!id.success) return { error: "Invalid camera" };
  const apiKey = generateApiKey();
  const [camera] = await db
    .update(cameras)
    .set({ apiKeyHash: hashApiKey(apiKey), apiKeyPrefix: apiKeyDisplayPrefix(apiKey) })
    .where(eq(cameras.id, id.data))
    .returning({ code: cameras.code });
  if (!camera) return { error: "Camera not found" };
  await audit({ actorId: admin.id, actorLabel: admin.name, action: "camera.key_rotated", entityType: "camera", entityId: id.data, details: { code: camera.code } });
  revalidatePath("/dashboard/cameras");
  return { apiKey, cameraCode: camera.code };
}

export async function setCameraStatusAction(formData: FormData) {
  const admin = await requireAdmin();
  const parsed = z.object({ cameraId: z.uuid(), status: z.enum(cameraStatus.enumValues) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;
  const [camera] = await db.update(cameras).set({ status: parsed.data.status }).where(eq(cameras.id, parsed.data.cameraId)).returning({ code: cameras.code });
  if (camera) {
    await audit({ actorId: admin.id, actorLabel: admin.name, action: "camera.status_changed", entityType: "camera", entityId: parsed.data.cameraId, details: { code: camera.code, status: parsed.data.status } });
  }
  revalidatePath("/dashboard/cameras");
}

export interface SimulateState {
  message?: string;
  error?: string;
  violationId?: string;
}

const TWO_WHEELER_TYPES: ViolationType[] = ["NO_HELMET", "NO_HELMET", "TRIPLE_RIDING", "WRONG_SIDE", "RED_LIGHT"];
const FOUR_WHEELER_TYPES: ViolationType[] = ["RED_LIGHT", "WRONG_SIDE", "OVERSPEEDING", "NO_SEATBELT"];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/**
 * Demo helper: pushes a synthetic detection through exactly the same service
 * the ingest API uses, so visitors can watch the pipeline (auto-confirm vs.
 * review queue, challan, notifications) without running the edge detector.
 */
export async function simulateDetectionAction(_prev: SimulateState, formData: FormData): Promise<SimulateState> {
  const user = await requireUser();
  if (!features.demo) return { error: "Simulation is only available when DEMO_MODE=true." };
  const id = z.uuid().safeParse(formData.get("cameraId"));
  if (!id.success) return { error: "Invalid camera" };
  const camera = await db.query.cameras.findFirst({ where: eq(cameras.id, id.data) });
  if (!camera) return { error: "Camera not found" };

  const registered = Math.random() < 0.85;
  const [vehicle] = registered ? await db.select().from(vehicles).orderBy(sql`random()`).limit(1) : [];
  const vehicleClass = vehicle?.vehicleClass ?? (Math.random() < 0.6 ? "MOTORCYCLE" : "CAR");
  const type = pick(vehicleClass === "MOTORCYCLE" ? TWO_WHEELER_TYPES : FOUR_WHEELER_TYPES);
  const plate = vehicle?.plateNumber ?? `UP32Z${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${1000 + Math.floor(Math.random() * 9000)}`;
  const confidence = Math.round((0.62 + Math.random() * 0.37) * 1000) / 1000;

  await touchCamera(camera.id, { version: "simulator", fps: 24, frames_processed: 0, queue_size: 0, received_at: new Date().toISOString() });
  const result = await ingestViolation(camera, {
    plateNumber: plate,
    type,
    confidence,
    detectedAt: new Date(),
    vehicleClass,
    metadata: { source: "dashboard-simulator", simulated: true, triggeredBy: user.name },
    syntheticEvidence: true,
  });
  if (result.kind === "duplicate") return { message: `Duplicate of ${result.reference}, ignored by dedup window.`, violationId: result.id };
  if (result.challanId) {
    const challanId = result.challanId;
    after(() => notifyChallan(challanId, "ISSUED"));
  }
  revalidatePath("/dashboard", "layout");
  return {
    violationId: result.id,
    message:
      result.status === "CONFIRMED"
        ? `${result.reference}: auto-confirmed (${Math.round(confidence * 100)}%), challan ${result.challanNumber} issued.`
        : `${result.reference}: sent to review queue (${Math.round(confidence * 100)}% confidence${vehicle ? "" : ", unregistered plate"}).`,
  };
}
