"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/dal";
import { notifyChallan } from "@/lib/notifications/dispatch";
import { isValidPlate, normalizePlate } from "@/lib/plates";
import { confirmViolation, rejectViolation, ReviewError } from "@/lib/violations/service";

export interface ReviewState {
  error?: string;
}

const confirmSchema = z.object({
  violationId: z.uuid(),
  plateNumber: z.string().trim().max(16).optional(),
  note: z.string().trim().max(500).optional(),
});

export async function confirmAction(_prev: ReviewState, formData: FormData): Promise<ReviewState> {
  const officer = await requireUser();
  const parsed = confirmSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Invalid request." };
  const { violationId, note } = parsed.data;

  let correctedPlate: string | undefined;
  if (parsed.data.plateNumber) {
    correctedPlate = normalizePlate(parsed.data.plateNumber);
    if (!isValidPlate(correctedPlate)) return { error: `"${parsed.data.plateNumber}" is not a valid registration number.` };
  }

  try {
    const challan = await confirmViolation(violationId, officer, { correctedPlate, note });
    after(() => notifyChallan(challan.id, "ISSUED"));
    revalidatePath("/dashboard", "layout");
  } catch (err) {
    if (err instanceof ReviewError) return { error: err.message };
    throw err;
  }
  redirect(`/dashboard/violations/${violationId}?reviewed=confirmed`);
}

const rejectSchema = z.object({
  violationId: z.uuid(),
  note: z.string().trim().min(3, "Give a short reason for rejecting").max(500),
});

export async function rejectAction(_prev: ReviewState, formData: FormData): Promise<ReviewState> {
  const officer = await requireUser();
  const parsed = rejectSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
  try {
    await rejectViolation(parsed.data.violationId, officer, parsed.data.note);
    revalidatePath("/dashboard", "layout");
  } catch (err) {
    if (err instanceof ReviewError) return { error: err.message };
    throw err;
  }
  redirect(`/dashboard/violations/${parsed.data.violationId}?reviewed=rejected`);
}
