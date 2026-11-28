import { formatPlate } from "@/lib/plates";
import { VIOLATION_RULES } from "@/lib/violations/catalog";
import type { ViolationType } from "@/db/schema";

export interface ChallanContext {
  challanNumber: string;
  amount: number;
  dueDate: Date;
  plateNumber: string;
  ownerName: string;
  violationType: ViolationType;
  locationName: string;
  detectedAt: Date;
  appUrl: string;
  /** HMAC that authorises opening the public challan page (see challan-token.ts). */
  accessToken: string;
}

const inr = (n: number) => `Rs ${n.toLocaleString("en-IN")}`;
const when = (d: Date) =>
  d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
const day = (d: Date) => d.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

export function challanLink(ctx: Pick<ChallanContext, "appUrl" | "challanNumber" | "accessToken">): string {
  return `${ctx.appUrl.replace(/\/$/, "")}/challan/${encodeURIComponent(ctx.challanNumber)}?t=${ctx.accessToken}`;
}

/** Kept short: one SMS segment is 160 GSM-7 characters, and this targets at most 2. */
export function violatorSms(ctx: ChallanContext): string {
  const rule = VIOLATION_RULES[ctx.violationType];
  return (
    `e-Challan ${ctx.challanNumber}: ${formatPlate(ctx.plateNumber)} - ${rule.label} at ${ctx.locationName}, ` +
    `${when(ctx.detectedAt)}. Fine ${inr(ctx.amount)}, due ${day(ctx.dueDate)}. ` +
    `View & pay: ${challanLink(ctx)}`
  );
}

export function violatorEmail(ctx: ChallanContext): { subject: string; text: string } {
  const rule = VIOLATION_RULES[ctx.violationType];
  return {
    subject: `e-Challan ${ctx.challanNumber} issued for vehicle ${formatPlate(ctx.plateNumber)}`,
    text: [
      `Dear ${ctx.ownerName},`,
      ``,
      `A traffic violation was recorded for your vehicle ${formatPlate(ctx.plateNumber)}.`,
      ``,
      `Challan number : ${ctx.challanNumber}`,
      `Violation      : ${rule.label} (${rule.section}, Motor Vehicles Act)`,
      `Location       : ${ctx.locationName}`,
      `Date & time    : ${when(ctx.detectedAt)}`,
      `Fine amount    : ${inr(ctx.amount)}`,
      `Due date       : ${day(ctx.dueDate)}`,
      ``,
      `View the photographic evidence and pay online: ${challanLink(ctx)}`,
      ``,
      `If you believe this challan was issued in error, reply to this email with the challan number.`,
    ].join("\n"),
  };
}

export function authoritySms(ctx: ChallanContext): string {
  return (
    `[TVDS] ${VIOLATION_RULES[ctx.violationType].label} by ${formatPlate(ctx.plateNumber)} at ` +
    `${ctx.locationName}, ${when(ctx.detectedAt)}. Challan ${ctx.challanNumber} (${inr(ctx.amount)}) issued.`
  );
}

export function reminderSms(ctx: ChallanContext): string {
  return (
    `Reminder: e-Challan ${ctx.challanNumber} for ${formatPlate(ctx.plateNumber)} (${inr(ctx.amount)}) ` +
    `was due on ${day(ctx.dueDate)}. Pay now to avoid court referral: ${challanLink(ctx)}`
  );
}

export function paymentReceiptSms(ctx: ChallanContext & { paymentReference: string }): string {
  return (
    `Payment received for e-Challan ${ctx.challanNumber} (${inr(ctx.amount)}). ` +
    `Ref ${ctx.paymentReference}. Thank you for driving safely.`
  );
}

/** "+91 79751 00340" -> "+917975100340"; bare 10-digit Indian numbers get +91. */
export function toE164(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return digits;
}
