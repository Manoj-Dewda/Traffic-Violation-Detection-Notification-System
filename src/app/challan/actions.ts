"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { publicChallanPath, verifyChallanAccessToken } from "@/lib/challan-token";
import { notifyChallan } from "@/lib/notifications/dispatch";
import { lookupChallansForCitizen } from "@/lib/queries/registry";
import { features } from "@/lib/env";
import { clientIp } from "@/lib/rate-limit";
import { consumeLimit, peekLimit } from "@/lib/rate-limit-store";
import { challanLookupSchema } from "@/lib/validation";
import { markChallanPaid } from "@/lib/violations/service";

export interface LookupState {
  error?: string;
  fieldErrors?: Record<string, string>;
  plate?: string;
  results?: {
    challanNumber: string;
    href: string;
    amount: number;
    status: "UNPAID" | "PAID" | "CANCELLED";
    dueDate: string;
    violationType: string;
    location: string;
    detectedAt: string;
  }[];
}

export async function lookupAction(_prev: LookupState, formData: FormData): Promise<LookupState> {
  const ipLimit = await consumeLimit(`lookup:ip:${clientIp(await headers())}`, 20, 10 * 60_000);
  if (!ipLimit.ok) return { error: "Too many lookups from your network. Please wait a few minutes." };

  const parsed = challanLookupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
    return { fieldErrors };
  }
  // The phone digits are only a 4-digit factor, so also cap failed guesses per plate
  // (shared across all instances/IPs) to make walking all 10,000 combinations impractical.
  const plateKey = `lookup:plate:${parsed.data.plateNumber}`;
  if (!(await peekLimit(plateKey, 5)).ok) {
    return { error: "Too many failed attempts for this vehicle. Try again in an hour." };
  }
  const found = await lookupChallansForCitizen(parsed.data.plateNumber, parsed.data.phoneLast4);
  // Same message for "no vehicle" and "wrong phone" so the form can't be used to probe the registry.
  if (!found) {
    await consumeLimit(plateKey, 5, 60 * 60_000);
    return { error: "No records match that vehicle number and mobile number." };
  }

  return {
    plate: found.vehicle.plateNumber,
    results: found.challans.map((c) => ({
      challanNumber: c.challanNumber,
      href: publicChallanPath(c.challanNumber),
      amount: c.amount,
      status: c.status,
      dueDate: c.dueDate.toISOString(),
      violationType: c.violation.type,
      location: c.violation.camera.locationName,
      detectedAt: c.violation.detectedAt.toISOString(),
    })),
  };
}

const paySchema = z.object({
  challanNumber: z.string().max(32),
  token: z.string().max(64),
  method: z.enum(["UPI", "CARD", "NETBANKING"]),
});

/**
 * Mock payment gateway, enabled only when DEMO_MODE=true. A real deployment
 * redirects to a payment gateway (Razorpay / PayGov) and marks the challan paid
 * from the gateway's signed webhook, never from a browser form post.
 */
export async function payAction(formData: FormData) {
  if (!features.demo) redirect("/challan");
  const parsed = paySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect("/challan");
  const { challanNumber, token, method } = parsed.data;
  if (!verifyChallanAccessToken(challanNumber, token)) redirect("/challan");

  const limit = await consumeLimit(`pay:${clientIp(await headers())}`, 10, 10 * 60_000);
  if (!limit.ok) redirect(`${publicChallanPath(challanNumber)}&error=rate`);

  const challan = await db.query.challans.findFirst({ where: (c, { eq }) => eq(c.challanNumber, challanNumber), columns: { id: true } });
  if (challan) {
    const ref = `${method}-${Date.now().toString(36).toUpperCase()}`;
    const paid = await markChallanPaid(challan.id, { label: "citizen" }, ref);
    if (paid) after(() => notifyChallan(challan.id, "PAID"));
  }
  redirect(`${publicChallanPath(challanNumber)}&paid=1`);
}
