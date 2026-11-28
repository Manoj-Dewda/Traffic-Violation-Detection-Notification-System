"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/dal";
import { notifyChallan } from "@/lib/notifications/dispatch";
import { cancelChallan, markChallanPaid, ReviewError } from "@/lib/violations/service";

export interface ChallanActionState {
  error?: string;
  ok?: boolean;
}

export async function markPaidAction(_prev: ChallanActionState, formData: FormData): Promise<ChallanActionState> {
  const officer = await requireUser();
  const parsed = z
    .object({ challanId: z.uuid(), paymentReference: z.string().trim().max(64).optional() })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Invalid request." };
  const ref = parsed.data.paymentReference ? `CASH-${parsed.data.paymentReference.toUpperCase()}` : undefined;
  const result = await markChallanPaid(parsed.data.challanId, { id: officer.id, label: officer.name }, ref);
  if (!result) return { error: "Challan is not unpaid." };
  after(() => notifyChallan(parsed.data.challanId, "PAID"));
  revalidatePath("/dashboard", "layout");
  return { ok: true };
}

export async function cancelAction(_prev: ChallanActionState, formData: FormData): Promise<ChallanActionState> {
  const officer = await requireUser();
  const parsed = z
    .object({ challanId: z.uuid(), reason: z.string().trim().min(3, "Give a reason").max(300) })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
  try {
    await cancelChallan(parsed.data.challanId, officer, parsed.data.reason);
  } catch (err) {
    if (err instanceof ReviewError) return { error: err.message };
    throw err;
  }
  revalidatePath("/dashboard", "layout");
  return { ok: true };
}
