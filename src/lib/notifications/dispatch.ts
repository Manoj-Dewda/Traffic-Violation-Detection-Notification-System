import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { challans, notifications } from "@/db/schema";
import { challanAccessToken } from "@/lib/challan-token";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { sendEmail, sendSms, type DeliveryResult } from "./providers";
import {
  authoritySms,
  paymentReceiptSms,
  reminderSms,
  violatorEmail,
  violatorSms,
  type ChallanContext,
} from "./templates";

type Kind = "ISSUED" | "REMINDER" | "PAID";

async function loadContext(challanId: string) {
  const challan = await db.query.challans.findFirst({
    where: eq(challans.id, challanId),
    with: {
      vehicle: true,
      violation: { with: { camera: { with: { authority: true } } } },
    },
  });
  if (!challan) return null;
  const ctx: ChallanContext = {
    challanNumber: challan.challanNumber,
    amount: challan.amount,
    dueDate: challan.dueDate,
    plateNumber: challan.vehicle.plateNumber,
    ownerName: challan.vehicle.ownerName,
    violationType: challan.violation.type,
    locationName: challan.violation.camera.locationName,
    detectedAt: challan.violation.detectedAt,
    appUrl: env.APP_URL ?? "http://localhost:3000",
    accessToken: challanAccessToken(challan.challanNumber),
  };
  return { challan, ctx };
}

async function record(
  base: { challanId: string; violationId: string },
  channel: "SMS" | "EMAIL",
  recipientType: "VIOLATOR" | "AUTHORITY",
  recipient: string,
  body: string,
  result: DeliveryResult,
  subject?: string,
) {
  await db.insert(notifications).values({
    ...base,
    channel,
    recipientType,
    recipient,
    subject,
    body,
    status: result.status,
    providerMessageId: result.providerMessageId,
    error: result.error,
  });
  if (result.status === "FAILED") {
    logger.warn("notification.failed", { channel, recipientType, challanId: base.challanId, error: result.error });
  }
}

/**
 * Sends every message for a challan event and records each attempt. Never
 * throws: a provider outage must not roll back the challan itself.
 */
export async function notifyChallan(challanId: string, kind: Kind): Promise<boolean> {
  try {
    const loaded = await loadContext(challanId);
    if (!loaded) return false;
    const { challan, ctx } = loaded;
    const base = { challanId: challan.id, violationId: challan.violationId };
    const owner = challan.vehicle;
    const jobs: Promise<void>[] = [];
    let ownerReached = false;
    const markOwner = (r: DeliveryResult) => {
      if (r.status !== "FAILED") ownerReached = true;
      return r;
    };

    if (kind === "ISSUED") {
      const sms = violatorSms(ctx);
      jobs.push(sendSms(owner.ownerPhone, sms).then((r) => record(base, "SMS", "VIOLATOR", owner.ownerPhone, sms, r)));
      if (owner.ownerEmail) {
        const mail = violatorEmail(ctx);
        jobs.push(
          sendEmail(owner.ownerEmail, mail.subject, mail.text).then((r) =>
            record(base, "EMAIL", "VIOLATOR", owner.ownerEmail!, mail.text, r, mail.subject),
          ),
        );
      }
      const authority = challan.violation.camera.authority;
      if (authority) {
        const alert = authoritySms(ctx);
        jobs.push(sendSms(authority.phone, alert).then((r) => record(base, "SMS", "AUTHORITY", authority.phone, alert, r)));
      }
    } else if (kind === "REMINDER") {
      const sms = reminderSms(ctx);
      jobs.push(sendSms(owner.ownerPhone, sms).then((r) => record(base, "SMS", "VIOLATOR", owner.ownerPhone, sms, markOwner(r))));
    } else {
      const sms = paymentReceiptSms({ ...ctx, paymentReference: challan.paymentReference ?? "-" });
      jobs.push(sendSms(owner.ownerPhone, sms).then((r) => record(base, "SMS", "VIOLATOR", owner.ownerPhone, sms, r)));
    }

    await Promise.allSettled(jobs);
    return kind === "REMINDER" ? ownerReached : true;
  } catch (err) {
    logger.error("notification.dispatch_error", { challanId, kind, error: String(err) });
    return false;
  }
}
