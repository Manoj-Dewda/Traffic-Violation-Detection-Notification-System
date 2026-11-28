"use server";

import { and, count, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { challans, vehicles, violations } from "@/db/schema";
import { audit } from "@/lib/audit";
import { requireAdmin, requireUser } from "@/lib/auth/dal";
import { vehicleFormSchema } from "@/lib/validation";

export interface VehicleFormState {
  error?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
  ok?: boolean;
}

function parse(formData: FormData) {
  const raw = Object.fromEntries(formData) as Record<string, string>;
  const parsed = vehicleFormSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
    return { error: { fieldErrors, values: raw } as VehicleFormState };
  }
  return { data: parsed.data, raw };
}

export async function createVehicleAction(_prev: VehicleFormState, formData: FormData): Promise<VehicleFormState> {
  const user = await requireUser();
  const result = parse(formData);
  if (result.error) return result.error;

  const existing = await db.query.vehicles.findFirst({ where: eq(vehicles.plateNumber, result.data.plateNumber), columns: { id: true } });
  if (existing) return { fieldErrors: { plateNumber: "A vehicle with this plate is already registered" }, values: result.raw };

  const [vehicle] = await db.insert(vehicles).values(result.data).returning({ id: vehicles.id });
  // Attach past unmatched detections of this plate so they can now be confirmed.
  await db.update(violations).set({ vehicleId: vehicle.id }).where(and(eq(violations.plateNumber, result.data.plateNumber), isNull(violations.vehicleId)));
  await audit({ actorId: user.id, actorLabel: user.name, action: "vehicle.created", entityType: "vehicle", entityId: vehicle.id, details: { plate: result.data.plateNumber } });
  revalidatePath("/dashboard/vehicles");
  redirect(`/dashboard/vehicles/${vehicle.id}`);
}

export async function updateVehicleAction(_prev: VehicleFormState, formData: FormData): Promise<VehicleFormState> {
  const user = await requireUser();
  const idParsed = z.uuid().safeParse(formData.get("id"));
  if (!idParsed.success) return { error: "Vehicle not found" };
  const id = idParsed.data;
  const result = parse(formData);
  if (result.error) return result.error;

  const clash = await db.query.vehicles.findFirst({ where: eq(vehicles.plateNumber, result.data.plateNumber), columns: { id: true } });
  if (clash && clash.id !== id) return { fieldErrors: { plateNumber: "Another vehicle already uses this plate" }, values: result.raw };

  const updated = await db.update(vehicles).set(result.data).where(eq(vehicles.id, id)).returning({ id: vehicles.id });
  if (!updated.length) return { error: "Vehicle not found" };
  await audit({ actorId: user.id, actorLabel: user.name, action: "vehicle.updated", entityType: "vehicle", entityId: id, details: { plate: result.data.plateNumber } });
  revalidatePath(`/dashboard/vehicles/${id}`);
  return { ok: true };
}

export async function deleteVehicleAction(formData: FormData) {
  const admin = await requireAdmin();
  const idParsed = z.uuid().safeParse(formData.get("id"));
  if (!idParsed.success) redirect("/dashboard/vehicles");
  const id = idParsed.data;
  const [{ n }] = await db.select({ n: count() }).from(challans).where(eq(challans.vehicleId, id));
  if (n > 0) redirect(`/dashboard/vehicles/${id}?error=has-challans`);
  let deleted: { plate: string }[];
  try {
    deleted = await db.delete(vehicles).where(eq(vehicles.id, id)).returning({ plate: vehicles.plateNumber });
  } catch {
    // A challan was issued between the check and the delete; the FK constraint protects the data.
    redirect(`/dashboard/vehicles/${id}?error=has-challans`);
  }
  if (deleted.length) {
    await audit({ actorId: admin.id, actorLabel: admin.name, action: "vehicle.deleted", entityType: "vehicle", entityId: id, details: { plate: deleted[0].plate } });
  }
  revalidatePath("/dashboard/vehicles");
  redirect("/dashboard/vehicles");
}
