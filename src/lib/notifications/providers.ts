import "server-only";
import { env, features } from "@/lib/env";
import { toE164 } from "./templates";

export interface DeliveryResult {
  status: "SENT" | "FAILED" | "SIMULATED";
  providerMessageId?: string;
  error?: string;
}

const TIMEOUT_MS = 8000;

/** Twilio Programmable SMS over its REST API (no SDK needed, keeps the bundle small). */
export async function sendSms(to: string, body: string): Promise<DeliveryResult> {
  if (!features.sms) return { status: "SIMULATED" };
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: toE164(to), From: env.TWILIO_FROM_NUMBER!, Body: body }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!res.ok) return { status: "FAILED", error: json.message ?? `Twilio HTTP ${res.status}` };
    return { status: "SENT", providerMessageId: json.sid };
  } catch (err) {
    return { status: "FAILED", error: err instanceof Error ? err.message : String(err) };
  }
}

/** Transactional email through Resend's REST API. */
export async function sendEmail(to: string, subject: string, text: string): Promise<DeliveryResult> {
  if (!features.email) return { status: "SIMULATED" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) return { status: "FAILED", error: json.message ?? `Resend HTTP ${res.status}` };
    return { status: "SENT", providerMessageId: json.id };
  } catch (err) {
    return { status: "FAILED", error: err instanceof Error ? err.message : String(err) };
  }
}
